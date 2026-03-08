import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { createAnalysisQueue } from '../analysis-queue.js';

function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  createTables(db);
  return db;
}

describe('analysis-queue', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = createTestDb();
  });

  afterEach(() => {
    db.close();
  });

  it('enqueue() inserts row with site, type, and timestamp', () => {
    const queue = createAnalysisQueue(db);
    queue.enqueue('default', 'comprehensive', 'claude_unavailable');

    const rows = db.prepare('SELECT * FROM analysis_queue').all() as Array<{
      site: string;
      analysis_type: string;
      trigger_reason: string;
      queued_at: string;
    }>;
    expect(rows).toHaveLength(1);
    expect(rows[0].site).toBe('default');
    expect(rows[0].analysis_type).toBe('comprehensive');
    expect(rows[0].trigger_reason).toBe('claude_unavailable');
    expect(rows[0].queued_at).toBeTruthy();
  });

  it('pending() returns entries where processed_at IS NULL and expired = 0', () => {
    const queue = createAnalysisQueue(db);
    queue.enqueue('site1', 'comprehensive');
    queue.enqueue('site2', 'security');

    // Mark one as processed
    const entries = queue.pending();
    queue.markProcessed(entries[0].id);

    const pending = queue.pending();
    expect(pending).toHaveLength(1);
    expect(pending[0].site).toBe('site2');
  });

  it('markProcessed() sets processed_at timestamp on entry', () => {
    const queue = createAnalysisQueue(db);
    queue.enqueue('default', 'comprehensive');

    const entries = queue.pending();
    queue.markProcessed(entries[0].id);

    const row = db.prepare('SELECT processed_at FROM analysis_queue WHERE id = ?').get(entries[0].id) as { processed_at: string | null };
    expect(row.processed_at).toBeTruthy();
  });

  it('expireStale() marks entries older than TTL as expired', () => {
    const queue = createAnalysisQueue(db);

    // Insert an entry with a timestamp 3 hours ago
    const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    db.prepare(
      'INSERT INTO analysis_queue (site, analysis_type, queued_at) VALUES (?, ?, ?)',
    ).run('default', 'comprehensive', threeHoursAgo);

    // Insert a recent entry
    queue.enqueue('default', 'security');

    // Expire with 2-hour TTL
    queue.expireStale(2 * 60 * 60 * 1000);

    const pending = queue.pending();
    expect(pending).toHaveLength(1);
    expect(pending[0].analysis_type).toBe('security');
  });

  it('pending() returns entries ordered by queued_at ASC (oldest first)', () => {
    const queue = createAnalysisQueue(db);

    // Insert entries with controlled timestamps
    const t1 = new Date(Date.now() - 2000).toISOString();
    const t2 = new Date(Date.now() - 1000).toISOString();
    const t3 = new Date().toISOString();

    db.prepare('INSERT INTO analysis_queue (site, analysis_type, queued_at) VALUES (?, ?, ?)').run('s1', 'comprehensive', t3);
    db.prepare('INSERT INTO analysis_queue (site, analysis_type, queued_at) VALUES (?, ?, ?)').run('s2', 'security', t1);
    db.prepare('INSERT INTO analysis_queue (site, analysis_type, queued_at) VALUES (?, ?, ?)').run('s3', 'rf', t2);

    const pending = queue.pending();
    expect(pending).toHaveLength(3);
    expect(pending[0].site).toBe('s2'); // oldest
    expect(pending[1].site).toBe('s3');
    expect(pending[2].site).toBe('s1'); // newest
  });

  it('size() returns count of pending entries', () => {
    const queue = createAnalysisQueue(db);
    expect(queue.size()).toBe(0);

    queue.enqueue('default', 'comprehensive');
    queue.enqueue('default', 'security');
    expect(queue.size()).toBe(2);

    const entries = queue.pending();
    queue.markProcessed(entries[0].id);
    expect(queue.size()).toBe(1);
  });
});
