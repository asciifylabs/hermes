import type Database from 'better-sqlite3';

/**
 * Result of anomaly detection via z-score comparison.
 */
export interface AnomalyResult {
  device_mac: string;
  metric: string;
  expected: number;
  actual: number;
  zScore: number;
  severity: 'critical' | 'warning';
}

/**
 * Detect anomalies by comparing recent telemetry_raw values against baselines
 * for the given hour_of_week slot.
 *
 * Uses z-score: |actual - expected| / stddev.
 * Filters out baselines with sample_count < 24 or stddev = 0.
 * Only considers telemetry from the last 30 minutes.
 *
 * @param db - Database connection
 * @param hourOfWeek - Current hour-of-week slot (0-167)
 * @param threshold - Z-score threshold (default 2.5)
 * @returns Anomalies above the threshold with severity classification
 */
export function detectAnomalies(
  db: Database.Database,
  hourOfWeek: number,
  threshold: number = 2.5,
): AnomalyResult[] {
  const rows = db.prepare(`
    SELECT
      t.device_mac,
      t.metric,
      t.value AS actual,
      b.avg_value AS expected,
      b.stddev
    FROM telemetry_raw t
    JOIN baselines b ON t.device_mac = b.device_mac
      AND t.metric = b.metric
      AND b.hour_of_week = ?
    WHERE t.timestamp > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 minutes')
      AND b.sample_count >= 24
      AND b.stddev > 0
  `).all(hourOfWeek) as Array<{
    device_mac: string;
    metric: string;
    actual: number;
    expected: number;
    stddev: number;
  }>;

  return rows
    .map(row => {
      const zScore = Math.abs(row.actual - row.expected) / row.stddev;
      return {
        device_mac: row.device_mac,
        metric: row.metric,
        expected: row.expected,
        actual: row.actual,
        zScore,
        severity: (zScore > 4 ? 'critical' : 'warning') as 'critical' | 'warning',
      };
    })
    .filter(a => a.zScore > threshold);
}
