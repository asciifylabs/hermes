import type Database from 'better-sqlite3';

export interface RetentionConfig {
  raw_days?: number;
  hourly_days?: number;
  daily_days?: number;
}

export interface RetentionResult {
  raw_deleted: number;
  hourly_deleted: number;
  daily_deleted: number;
}

/**
 * Delete rows older than the configured retention thresholds per table.
 * Returns count of deleted rows per table for logging.
 */
export function runRetention(db: Database.Database, config: RetentionConfig): RetentionResult {
  const result: RetentionResult = {
    raw_deleted: 0,
    hourly_deleted: 0,
    daily_deleted: 0,
  };

  if (config.raw_days !== undefined) {
    const cutoff = new Date(Date.now() - config.raw_days * 24 * 60 * 60 * 1000).toISOString();
    const info = db.prepare('DELETE FROM telemetry_raw WHERE timestamp < ?').run(cutoff);
    result.raw_deleted = info.changes;
  }

  if (config.hourly_days !== undefined) {
    const cutoff = new Date(Date.now() - config.hourly_days * 24 * 60 * 60 * 1000).toISOString();
    const info = db.prepare('DELETE FROM telemetry_hourly WHERE hour < ?').run(cutoff);
    result.hourly_deleted = info.changes;
  }

  if (config.daily_days !== undefined) {
    const cutoff = new Date(Date.now() - config.daily_days * 24 * 60 * 60 * 1000).toISOString();
    const info = db.prepare('DELETE FROM telemetry_daily WHERE day < ?').run(cutoff);
    result.daily_deleted = info.changes;
  }

  return result;
}
