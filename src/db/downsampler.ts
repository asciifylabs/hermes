import type Database from 'better-sqlite3';

/**
 * Aggregate raw telemetry data older than cutoffDays into hourly summary rows,
 * then delete the aggregated raw rows. Idempotent via INSERT OR REPLACE
 * with UNIQUE(device_mac, metric, hour) constraint.
 *
 * @returns Number of raw rows that were aggregated (and deleted).
 */
export function downsampleToHourly(db: Database.Database, cutoffDays: number): number {
  const cutoff = new Date(Date.now() - cutoffDays * 24 * 60 * 60 * 1000).toISOString();

  const run = db.transaction(() => {
    // Count rows to be processed
    const countResult = db.prepare(
      'SELECT COUNT(*) as cnt FROM telemetry_raw WHERE timestamp < ?'
    ).get(cutoff) as { cnt: number };
    const rowCount = countResult.cnt;

    if (rowCount === 0) return 0;

    // Aggregate into hourly table
    db.prepare(`
      INSERT OR REPLACE INTO telemetry_hourly (device_mac, metric, hour, avg_value, min_value, max_value, sample_count)
      SELECT
        device_mac,
        metric,
        strftime('%Y-%m-%dT%H:00:00', timestamp) as hour,
        AVG(value) as avg_value,
        MIN(value) as min_value,
        MAX(value) as max_value,
        COUNT(*) as sample_count
      FROM telemetry_raw
      WHERE timestamp < ?
      GROUP BY device_mac, metric, strftime('%Y-%m-%dT%H:00:00', timestamp)
    `).run(cutoff);

    // Delete aggregated raw rows
    db.prepare('DELETE FROM telemetry_raw WHERE timestamp < ?').run(cutoff);

    return rowCount;
  });

  return run();
}

/**
 * Aggregate hourly telemetry data older than cutoffDays into daily summary rows,
 * then delete the aggregated hourly rows. Idempotent via INSERT OR REPLACE
 * with UNIQUE(device_mac, metric, day) constraint.
 *
 * @returns Number of hourly rows that were aggregated (and deleted).
 */
export function downsampleToDaily(db: Database.Database, cutoffDays: number): number {
  const cutoff = new Date(Date.now() - cutoffDays * 24 * 60 * 60 * 1000).toISOString();

  const run = db.transaction(() => {
    const countResult = db.prepare(
      'SELECT COUNT(*) as cnt FROM telemetry_hourly WHERE hour < ?'
    ).get(cutoff) as { cnt: number };
    const rowCount = countResult.cnt;

    if (rowCount === 0) return 0;

    // Aggregate hourly into daily
    // For daily: avg of avgs (weighted would be better but simple avg is fine for monitoring),
    // min of mins, max of maxes, sum of sample counts
    db.prepare(`
      INSERT OR REPLACE INTO telemetry_daily (device_mac, metric, day, avg_value, min_value, max_value, sample_count)
      SELECT
        device_mac,
        metric,
        strftime('%Y-%m-%d', hour) as day,
        AVG(avg_value) as avg_value,
        MIN(min_value) as min_value,
        MAX(max_value) as max_value,
        SUM(sample_count) as sample_count
      FROM telemetry_hourly
      WHERE hour < ?
      GROUP BY device_mac, metric, strftime('%Y-%m-%d', hour)
    `).run(cutoff);

    // Delete aggregated hourly rows
    db.prepare('DELETE FROM telemetry_hourly WHERE hour < ?').run(cutoff);

    return rowCount;
  });

  return run();
}
