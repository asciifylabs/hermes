import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { detectAnomalies } from '../detector.js';

describe('detectAnomalies', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  afterEach(() => {
    db.close();
  });

  function insertBaseline(device_mac: string, metric: string, hourOfWeek: number, avg: number, stddev: number, sampleCount: number): void {
    db.prepare(`
      INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(device_mac, metric, hourOfWeek, avg, stddev, sampleCount, new Date().toISOString());
  }

  function insertTelemetryRaw(device_mac: string, metric: string, value: number, timestamp?: string): void {
    const ts = timestamp ?? new Date().toISOString();
    db.prepare(`
      INSERT INTO telemetry_raw (device_mac, metric, value, timestamp)
      VALUES (?, ?, ?, ?)
    `).run(device_mac, metric, value, ts);
  }

  it('detects anomalies above z-score threshold', () => {
    // Baseline: avg=50, stddev=5, sufficient samples
    insertBaseline('aa:bb:cc:dd:ee:ff', 'cpu', 0, 50, 5, 100);
    // Current: value=70 -> z-score = |70-50|/5 = 4.0
    insertTelemetryRaw('aa:bb:cc:dd:ee:ff', 'cpu', 70);

    const anomalies = detectAnomalies(db, 0);
    expect(anomalies.length).toBe(1);
    expect(anomalies[0].device_mac).toBe('aa:bb:cc:dd:ee:ff');
    expect(anomalies[0].metric).toBe('cpu');
    expect(anomalies[0].expected).toBe(50);
    expect(anomalies[0].actual).toBe(70);
    expect(anomalies[0].zScore).toBeCloseTo(4.0, 1);
  });

  it('classifies severity: critical for z-score > 4', () => {
    insertBaseline('aa:bb:cc:dd:ee:ff', 'cpu', 0, 50, 5, 100);
    insertTelemetryRaw('aa:bb:cc:dd:ee:ff', 'cpu', 75); // z = 5

    const anomalies = detectAnomalies(db, 0);
    expect(anomalies[0].severity).toBe('critical');
  });

  it('classifies severity: warning for z-score > threshold but <= 4', () => {
    insertBaseline('aa:bb:cc:dd:ee:ff', 'cpu', 0, 50, 5, 100);
    insertTelemetryRaw('aa:bb:cc:dd:ee:ff', 'cpu', 65); // z = 3.0

    const anomalies = detectAnomalies(db, 0, 2.5);
    expect(anomalies[0].severity).toBe('warning');
  });

  it('does not return values below threshold', () => {
    insertBaseline('aa:bb:cc:dd:ee:ff', 'cpu', 0, 50, 5, 100);
    insertTelemetryRaw('aa:bb:cc:dd:ee:ff', 'cpu', 55); // z = 1.0

    const anomalies = detectAnomalies(db, 0, 2.5);
    expect(anomalies.length).toBe(0);
  });

  it('filters out baselines with sample_count < 24', () => {
    insertBaseline('aa:bb:cc:dd:ee:ff', 'cpu', 0, 50, 5, 10); // Only 10 samples
    insertTelemetryRaw('aa:bb:cc:dd:ee:ff', 'cpu', 100); // Would be huge z-score

    const anomalies = detectAnomalies(db, 0);
    expect(anomalies.length).toBe(0);
  });

  it('filters out baselines with stddev = 0', () => {
    insertBaseline('aa:bb:cc:dd:ee:ff', 'cpu', 0, 50, 0, 100); // stddev = 0
    insertTelemetryRaw('aa:bb:cc:dd:ee:ff', 'cpu', 100);

    const anomalies = detectAnomalies(db, 0);
    expect(anomalies.length).toBe(0);
  });

  it('only considers telemetry from last 30 minutes', () => {
    insertBaseline('aa:bb:cc:dd:ee:ff', 'cpu', 0, 50, 5, 100);
    // Old data (2 hours ago)
    const oldTs = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    insertTelemetryRaw('aa:bb:cc:dd:ee:ff', 'cpu', 100, oldTs);

    const anomalies = detectAnomalies(db, 0);
    expect(anomalies.length).toBe(0);
  });

  it('matches baselines by hour_of_week', () => {
    insertBaseline('aa:bb:cc:dd:ee:ff', 'cpu', 5, 50, 5, 100); // hour_of_week=5
    insertTelemetryRaw('aa:bb:cc:dd:ee:ff', 'cpu', 100);

    // Query for hour_of_week=0 should not match
    const anomalies = detectAnomalies(db, 0);
    expect(anomalies.length).toBe(0);

    // Query for hour_of_week=5 should match
    const anomalies5 = detectAnomalies(db, 5);
    expect(anomalies5.length).toBe(1);
  });

  it('returns multiple anomalies from different devices/metrics', () => {
    insertBaseline('aa:bb:cc:dd:ee:01', 'cpu', 0, 50, 5, 100);
    insertBaseline('aa:bb:cc:dd:ee:02', 'mem', 0, 30, 3, 100);

    insertTelemetryRaw('aa:bb:cc:dd:ee:01', 'cpu', 70); // z=4
    insertTelemetryRaw('aa:bb:cc:dd:ee:02', 'mem', 40); // z=3.33

    const anomalies = detectAnomalies(db, 0, 2.5);
    expect(anomalies.length).toBe(2);
  });
});
