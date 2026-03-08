/**
 * Degraded analysis: wraps agent.analyze() in a circuit breaker with
 * SQLite-backed queue fallback and rate-limited drain on recovery.
 *
 * When the Claude API is unavailable, analysis requests are queued.
 * When the circuit closes (recovery), queued entries drain at 1 per 30s.
 * Stale entries (>2h) are expired, not processed.
 */

import type { CircuitBreaker } from '../intelligence/circuit-breaker.js';
import type { AnalysisQueue } from '../intelligence/analysis-queue.js';

/** Minimal health metrics interface */
interface HealthMetrics {
  sentinel_analysis_queue_size: { set: (v: number) => void };
  sentinel_claude_requests_total: { inc: (labels: Record<string, string>) => void };
  sentinel_claude_tokens_total: { inc: (labels: Record<string, string>, value?: number) => void };
}

/** Result type from agent.analyze() */
interface AnalysisResult {
  recommendations: unknown[];
  token_usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_tokens: number;
    cache_creation_tokens: number;
  };
  model: string;
  turns: number;
  timestamp: string;
}

export interface DegradedAnalysisConfig {
  circuitBreaker: CircuitBreaker;
  analysisQueue: AnalysisQueue;
  analyze: (analysisType: string) => Promise<AnalysisResult | null>;
  health: HealthMetrics;
}

export interface DegradedAnalysis {
  runAnalysis(site: string, analysisType: string): Promise<AnalysisResult | null>;
  startDrain(): void;
  stopDrain(): void;
}

/** Drain interval: 30 seconds */
const DRAIN_INTERVAL_MS = 30_000;

/** TTL for stale queue entries: 2 hours */
const STALE_TTL_MS = 7_200_000;

export function createDegradedAnalysis(config: DegradedAnalysisConfig): DegradedAnalysis {
  const { circuitBreaker, analysisQueue, analyze, health } = config;
  let drainTimer: ReturnType<typeof setInterval> | null = null;

  function updateQueueMetric(): void {
    health.sentinel_analysis_queue_size.set(analysisQueue.size());
  }

  async function runAnalysis(
    site: string,
    analysisType: string,
  ): Promise<AnalysisResult | null> {
    const result = await circuitBreaker.execute<AnalysisResult | null>(
      // Normal path: call agent.analyze()
      () => analyze(analysisType),
      // Fallback path: enqueue and return null
      () => {
        analysisQueue.enqueue(site, analysisType, 'claude_unavailable');
        updateQueueMetric();
        return null;
      },
    );

    return result;
  }

  async function drainOne(): Promise<void> {
    // First expire stale entries
    analysisQueue.expireStale(STALE_TTL_MS);

    const entries = analysisQueue.pending();
    if (entries.length === 0) {
      stopDrain();
      updateQueueMetric();
      return;
    }

    // Process one entry
    const entry = entries[0];
    try {
      await analyze(entry.analysis_type);
      analysisQueue.markProcessed(entry.id);
    } catch {
      // If analyze fails during drain, mark processed to avoid infinite retry
      // The circuit breaker will handle re-opening if needed
      analysisQueue.markProcessed(entry.id);
    }

    updateQueueMetric();
  }

  function startDrain(): void {
    if (drainTimer) return;
    drainTimer = setInterval(() => {
      void drainOne();
    }, DRAIN_INTERVAL_MS);
  }

  function stopDrain(): void {
    if (drainTimer) {
      clearInterval(drainTimer);
      drainTimer = null;
    }
  }

  return { runAnalysis, startDrain, stopDrain };
}
