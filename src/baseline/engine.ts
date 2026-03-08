import type Database from 'better-sqlite3';
import type { BaselineProfile } from './types.js';
import { DEFAULT_BASELINE_CONFIG } from './types.js';

/**
 * Compute hour-of-week (0-167) from an ISO 8601 timestamp.
 * Sunday = 0..23, Monday = 24..47, ..., Saturday = 144..167.
 */
export function computeHourOfWeek(timestamp: string): number {
  const d = new Date(timestamp);
  return d.getUTCDay() * 24 + d.getUTCHours();
}

/**
 * Compute baselines from telemetry_hourly data.
 *
 * Groups all hourly rows by (device_mac, metric, hour_of_week), computes
 * avg and population stddev, then upserts into the baselines table.
 *
 * This is a full recompute from hourly data -- idempotent via ON CONFLICT.
 */
export function computeBaselines(db: Database.Database): void {
  // Compute aggregates from telemetry_hourly grouped by hour_of_week.
  // We parse hour_of_week from the ISO hour string in TypeScript since
  // SQLite doesn't have a direct getUTCDay equivalent that matches JS.
  const rows = db.prepare(`
    SELECT device_mac, metric, hour, avg_value
    FROM telemetry_hourly
  `).all() as Array<{
    device_mac: string;
    metric: string;
    hour: string;
    avg_value: number;
  }>;

  // Group by (device_mac, metric, hour_of_week)
  const groups = new Map<string, number[]>();
  for (const row of rows) {
    const hourOfWeek = computeHourOfWeek(row.hour);
    const key = `${row.device_mac}|${row.metric}|${hourOfWeek}`;
    const arr = groups.get(key);
    if (arr) {
      arr.push(row.avg_value);
    } else {
      groups.set(key, [row.avg_value]);
    }
  }

  // Upsert each group into baselines
  const upsert = db.prepare(`
    INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_mac, metric, hour_of_week)
    DO UPDATE SET
      avg_value = excluded.avg_value,
      stddev = excluded.stddev,
      sample_count = excluded.sample_count,
      updated_at = excluded.updated_at
  `);

  const now = new Date().toISOString();

  const transaction = db.transaction(() => {
    for (const [key, values] of groups) {
      const [device_mac, metric, hourStr] = key.split('|');
      const hourOfWeek = parseInt(hourStr, 10);

      const avg = values.reduce((a, b) => a + b, 0) / values.length;

      // Population standard deviation
      let stddev = 0;
      if (values.length > 1) {
        const variance = values.reduce((sum, v) => sum + (v - avg) ** 2, 0) / values.length;
        stddev = Math.sqrt(variance);
      }

      upsert.run(device_mac, metric, hourOfWeek, avg, stddev, values.length, now);
    }
  });

  transaction();
}

/**
 * Get a stored baseline profile for a specific device/metric/hour slot.
 * Returns null if no baseline exists.
 */
export function getBaseline(
  db: Database.Database,
  device_mac: string,
  metric: string,
  hourOfWeek: number,
): BaselineProfile | null {
  const row = db.prepare(`
    SELECT device_mac, metric, hour_of_week, avg_value, stddev, sample_count
    FROM baselines
    WHERE device_mac = ? AND metric = ? AND hour_of_week = ?
  `).get(device_mac, metric, hourOfWeek) as BaselineProfile | undefined;

  return row ?? null;
}

/**
 * Check if the observation period is complete.
 *
 * Returns true only if ALL baselines have sample_count >= minSampleCount.
 * Returns false if no baselines exist or any baseline is below threshold.
 */
export function isObservationComplete(
  db: Database.Database,
  minSampleCount: number = DEFAULT_BASELINE_CONFIG.min_sample_count,
): boolean {
  const row = db.prepare(`
    SELECT MIN(sample_count) as min_count, COUNT(*) as total
    FROM baselines
  `).get() as { min_count: number | null; total: number };

  if (!row || row.total === 0 || row.min_count === null) {
    return false;
  }

  return row.min_count >= minSampleCount;
}
