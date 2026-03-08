/**
 * SQLite-backed analysis queue with TTL expiration.
 *
 * When the circuit breaker is open (Claude API unavailable), analysis
 * requests are enqueued here. On recovery, the queue drains at a
 * rate-limited pace. Entries older than a configurable TTL are expired
 * rather than processed.
 */

import type Database from 'better-sqlite3';

export interface QueueEntry {
  id: number;
  site: string;
  analysis_type: string;
  trigger_reason: string | null;
  queued_at: string;
}

export interface AnalysisQueue {
  enqueue(site: string, analysisType: string, triggerReason?: string): void;
  pending(): QueueEntry[];
  markProcessed(id: number): void;
  expireStale(ttlMs?: number): void;
  size(): number;
}

/** Default TTL: 2 hours */
const DEFAULT_TTL_MS = 7_200_000;

export function createAnalysisQueue(db: Database.Database): AnalysisQueue {
  const insertStmt = db.prepare(
    `INSERT INTO analysis_queue (site, analysis_type, trigger_reason, queued_at)
     VALUES (?, ?, ?, ?)`,
  );

  const pendingStmt = db.prepare(
    `SELECT id, site, analysis_type, trigger_reason, queued_at
     FROM analysis_queue
     WHERE processed_at IS NULL AND expired = 0
     ORDER BY queued_at ASC`,
  );

  const markProcessedStmt = db.prepare(
    `UPDATE analysis_queue SET processed_at = ? WHERE id = ?`,
  );

  const expireStmt = db.prepare(
    `UPDATE analysis_queue
     SET expired = 1
     WHERE processed_at IS NULL AND expired = 0 AND queued_at < ?`,
  );

  const sizeStmt = db.prepare(
    `SELECT COUNT(*) AS cnt FROM analysis_queue
     WHERE processed_at IS NULL AND expired = 0`,
  );

  function enqueue(
    site: string,
    analysisType: string,
    triggerReason?: string,
  ): void {
    insertStmt.run(site, analysisType, triggerReason ?? null, new Date().toISOString());
  }

  function pending(): QueueEntry[] {
    return pendingStmt.all() as QueueEntry[];
  }

  function markProcessed(id: number): void {
    markProcessedStmt.run(new Date().toISOString(), id);
  }

  function expireStale(ttlMs: number = DEFAULT_TTL_MS): void {
    const cutoff = new Date(Date.now() - ttlMs).toISOString();
    expireStmt.run(cutoff);
  }

  function size(): number {
    const row = sizeStmt.get() as { cnt: number };
    return row.cnt;
  }

  return { enqueue, pending, markProcessed, expireStale, size };
}
