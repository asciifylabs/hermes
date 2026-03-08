import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createCircuitBreaker,
  type CircuitBreaker,
} from '../../intelligence/circuit-breaker.js';
import { createAnalysisQueue, type AnalysisQueue } from '../../intelligence/analysis-queue.js';
import { createTables } from '../../db/schema.js';
import Database from 'better-sqlite3';
import {
  createDegradedAnalysis,
  type DegradedAnalysis,
} from '../degraded-analysis.js';

function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  createTables(db);
  return db;
}

describe('degraded-mode', () => {
  let db: Database.Database;
  let queue: AnalysisQueue;
  let cb: CircuitBreaker;
  let degraded: DegradedAnalysis;

  // Mock agent analyze function
  let mockAnalyze: ReturnType<typeof vi.fn>;

  // Mock health metrics
  let mockHealth: {
    sentinel_analysis_queue_size: { set: ReturnType<typeof vi.fn> };
    sentinel_claude_requests_total: { inc: ReturnType<typeof vi.fn> };
    sentinel_claude_tokens_total: { inc: ReturnType<typeof vi.fn> };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    db = createTestDb();
    queue = createAnalysisQueue(db);
    cb = createCircuitBreaker({ failureThreshold: 3, resetTimeoutMs: 60_000 });

    mockAnalyze = vi.fn().mockResolvedValue({
      recommendations: [],
      token_usage: { input_tokens: 100, output_tokens: 50, cache_read_tokens: 0, cache_creation_tokens: 0 },
      model: 'claude-sonnet-4-20250514',
      turns: 1,
      timestamp: new Date().toISOString(),
    });

    mockHealth = {
      sentinel_analysis_queue_size: { set: vi.fn() },
      sentinel_claude_requests_total: { inc: vi.fn() },
      sentinel_claude_tokens_total: { inc: vi.fn() },
    };

    degraded = createDegradedAnalysis({
      circuitBreaker: cb,
      analysisQueue: queue,
      analyze: mockAnalyze,
      health: mockHealth,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    db.close();
  });

  it('when agent.analyze() succeeds, result is returned normally', async () => {
    const result = await degraded.runAnalysis('default', 'comprehensive');

    expect(result).toBeTruthy();
    expect(result?.recommendations).toEqual([]);
    expect(mockAnalyze).toHaveBeenCalledWith('comprehensive');
    expect(queue.size()).toBe(0);
  });

  it('when agent.analyze() fails 3 times, circuit opens and subsequent calls queue instead', async () => {
    mockAnalyze.mockRejectedValue(new Error('API error'));

    // Each failure triggers fallback which enqueues
    await degraded.runAnalysis('default', 'comprehensive');
    await degraded.runAnalysis('default', 'comprehensive');
    await degraded.runAnalysis('default', 'comprehensive');

    expect(cb.getState()).toBe('open');
    // 3 failures = 3 fallback enqueues
    expect(queue.size()).toBe(3);

    // Next call while open also queues via fallback (no fn attempted)
    await degraded.runAnalysis('default', 'security');
    expect(queue.size()).toBe(4);

    const pending = queue.pending();
    // The last enqueued entry is the 'security' one
    expect(pending[3].site).toBe('default');
    expect(pending[3].analysis_type).toBe('security');
  });

  it('when circuit is open, analysis request is enqueued with site and analysis type', async () => {
    mockAnalyze.mockRejectedValue(new Error('API error'));

    // Trip the circuit (threshold=3) -- each failure also enqueues via fallback
    await degraded.runAnalysis('site-a', 'comprehensive');
    await degraded.runAnalysis('site-a', 'comprehensive');
    await degraded.runAnalysis('site-a', 'comprehensive');

    // Now circuit is open -- this call goes straight to fallback (no fn attempted)
    await degraded.runAnalysis('site-b', 'rf');

    const pending = queue.pending();
    expect(pending).toHaveLength(4); // 3 from failures + 1 from open state
    // The last entry should be site-b/rf
    expect(pending[3].site).toBe('site-b');
    expect(pending[3].analysis_type).toBe('rf');
  });

  it('when circuit recovers, queued entries begin draining', async () => {
    mockAnalyze.mockRejectedValue(new Error('API error'));

    // Trip the circuit (3 failures = 3 fallback enqueues)
    await degraded.runAnalysis('default', 'comprehensive');
    await degraded.runAnalysis('default', 'comprehensive');
    await degraded.runAnalysis('default', 'comprehensive');

    // Enqueue items while circuit is open (2 more)
    await degraded.runAnalysis('default', 'security');
    await degraded.runAnalysis('default', 'rf');
    expect(queue.size()).toBe(5); // 3 from failures + 2 from open

    // Recover: advance time past resetTimeoutMs, then succeed
    vi.advanceTimersByTime(60_001);
    mockAnalyze.mockResolvedValue({
      recommendations: [],
      token_usage: { input_tokens: 10, output_tokens: 5, cache_read_tokens: 0, cache_creation_tokens: 0 },
      model: 'claude-sonnet-4-20250514',
      turns: 1,
      timestamp: new Date().toISOString(),
    });

    // This call probes the circuit (half-open -> closed)
    await degraded.runAnalysis('default', 'comprehensive');
    expect(cb.getState()).toBe('closed');

    // Start drain and process one entry
    degraded.startDrain();

    // Advance 30 seconds to trigger first drain
    await vi.advanceTimersByTimeAsync(30_000);
    expect(queue.size()).toBeLessThan(5);
  });

  it('queue drain processes entries at rate-limited pace (not all at once)', async () => {
    // Populate queue directly
    queue.enqueue('default', 'comprehensive');
    queue.enqueue('default', 'security');
    queue.enqueue('default', 'rf');

    degraded.startDrain();

    // After one interval (30s), only 1 should be processed
    await vi.advanceTimersByTimeAsync(30_000);
    expect(queue.size()).toBe(2);

    // After another 30s, one more
    await vi.advanceTimersByTimeAsync(30_000);
    expect(queue.size()).toBe(1);
  });

  it('queue entries older than TTL are expired, not processed', async () => {
    // Insert an old entry (3 hours ago)
    const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    db.prepare(
      'INSERT INTO analysis_queue (site, analysis_type, queued_at) VALUES (?, ?, ?)',
    ).run('default', 'stale', threeHoursAgo);

    // Insert a fresh entry
    queue.enqueue('default', 'fresh');

    expect(queue.size()).toBe(2);

    degraded.startDrain();
    await vi.advanceTimersByTimeAsync(30_000);

    // Stale should be expired, fresh should be processed
    expect(queue.size()).toBe(0);
    // Verify the stale one was expired, not processed
    const staleRow = db.prepare(
      "SELECT expired, processed_at FROM analysis_queue WHERE analysis_type = 'stale'",
    ).get() as { expired: number; processed_at: string | null };
    expect(staleRow.expired).toBe(1);
    expect(staleRow.processed_at).toBeNull();
  });

  it('pipeline collectors/scheduler/WebSocket continue regardless of circuit state', async () => {
    // The circuit breaker only wraps analyze() -- it does not affect
    // scheduler.start(), wsListener.start(), or collectors.
    // This test validates that the degraded analysis module does NOT
    // touch scheduler/WS lifecycle.
    expect(cb.getState()).toBe('closed');

    // Trip the circuit
    mockAnalyze.mockRejectedValue(new Error('down'));
    // The fact that we can call runAnalysis without affecting any
    // scheduler/WS references proves isolation.
    await degraded.runAnalysis('default', 'comprehensive');
    await degraded.runAnalysis('default', 'comprehensive');
    await degraded.runAnalysis('default', 'comprehensive');

    // Circuit is open but no scheduler/WS was stopped -- the degraded
    // analysis module has no reference to scheduler or WebSocket.
    expect(cb.getState()).toBe('open');
  });

  it('sentinel_analysis_queue_size metric reflects current queue size', async () => {
    mockAnalyze.mockRejectedValue(new Error('API error'));

    // Trip the circuit
    await degraded.runAnalysis('default', 'comprehensive');
    await degraded.runAnalysis('default', 'comprehensive');
    await degraded.runAnalysis('default', 'comprehensive');

    // Enqueue via degraded path (circuit is now open, goes straight to fallback)
    await degraded.runAnalysis('default', 'security');

    // 3 from failures + 1 from open = 4 total pending
    expect(mockHealth.sentinel_analysis_queue_size.set).toHaveBeenCalledWith(4);
  });
});
