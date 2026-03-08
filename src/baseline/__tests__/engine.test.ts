import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { computeHourOfWeek, computeBaselines, getBaseline, isObservationComplete } from '../engine.js';

describe('computeHourOfWeek', () => {
  it('returns 0 for Sunday midnight UTC', () => {
    // 2026-03-08 is a Sunday
    expect(computeHourOfWeek('2026-03-08T00:00:00Z')).toBe(0);
  });

  it('returns 23 for Sunday 23:00 UTC', () => {
    expect(computeHourOfWeek('2026-03-08T23:00:00Z')).toBe(23);
  });

  it('returns 24 for Monday midnight UTC', () => {
    // 2026-03-09 is a Monday
    expect(computeHourOfWeek('2026-03-09T00:00:00Z')).toBe(24);
  });

  it('returns 167 for Saturday 23:00 UTC', () => {
    // 2026-03-14 is a Saturday
    expect(computeHourOfWeek('2026-03-14T23:00:00Z')).toBe(167);
  });

  it('returns correct value for Wednesday 14:00 UTC', () => {
    // 2026-03-11 is a Wednesday (day 3)
    expect(computeHourOfWeek('2026-03-11T14:00:00Z')).toBe(3 * 24 + 14); // 86
  });
});

describe('baseline engine', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  afterEach(() => {
    db.close();
  });

  function insertHourlyRow(device_mac: string, metric: string, hour: string, avg_value: number, sample_count: number): void {
    db.prepare(`
      INSERT INTO telemetry_hourly (device_mac, metric, hour, avg_value, min_value, max_value, sample_count)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(device_mac, metric, hour, avg_value, avg_value, avg_value, sample_count);
  }

  describe('computeBaselines', () => {
    it('computes baselines from telemetry_hourly data', () => {
      // Insert hourly data for a device on Sunday at different hours
      // 2026-03-08 is Sunday
      insertHourlyRow('aa:bb:cc:dd:ee:ff', 'cpu', '2026-03-08T00:00:00Z', 50, 10);
      insertHourlyRow('aa:bb:cc:dd:ee:ff', 'cpu', '2026-03-08T01:00:00Z', 60, 10);

      computeBaselines(db);

      const b0 = getBaseline(db, 'aa:bb:cc:dd:ee:ff', 'cpu', 0);
      expect(b0).not.toBeNull();
      expect(b0!.avg_value).toBe(50);
      expect(b0!.sample_count).toBeGreaterThan(0);

      const b1 = getBaseline(db, 'aa:bb:cc:dd:ee:ff', 'cpu', 1);
      expect(b1).not.toBeNull();
      expect(b1!.avg_value).toBe(60);
    });

    it('groups by device_mac, metric, and hour_of_week', () => {
      // Same hour, different devices
      insertHourlyRow('aa:bb:cc:dd:ee:01', 'cpu', '2026-03-08T00:00:00Z', 30, 5);
      insertHourlyRow('aa:bb:cc:dd:ee:02', 'cpu', '2026-03-08T00:00:00Z', 70, 5);

      computeBaselines(db);

      const b1 = getBaseline(db, 'aa:bb:cc:dd:ee:01', 'cpu', 0);
      const b2 = getBaseline(db, 'aa:bb:cc:dd:ee:02', 'cpu', 0);
      expect(b1!.avg_value).toBe(30);
      expect(b2!.avg_value).toBe(70);
    });

    it('computes stddev from multiple samples at the same hour_of_week', () => {
      // Two Sundays at hour 0 -- same hour_of_week slot
      insertHourlyRow('aa:bb:cc:dd:ee:ff', 'cpu', '2026-03-08T00:00:00Z', 40, 10);
      insertHourlyRow('aa:bb:cc:dd:ee:ff', 'cpu', '2026-03-15T00:00:00Z', 60, 10);

      computeBaselines(db);

      const b = getBaseline(db, 'aa:bb:cc:dd:ee:ff', 'cpu', 0);
      expect(b).not.toBeNull();
      expect(b!.avg_value).toBe(50); // (40+60)/2
      expect(b!.stddev).toBeCloseTo(10, 0); // population stddev of [40,60] = 10
      expect(b!.sample_count).toBe(2);
    });

    it('updates baselines incrementally on subsequent calls', () => {
      insertHourlyRow('aa:bb:cc:dd:ee:ff', 'cpu', '2026-03-08T00:00:00Z', 50, 10);
      computeBaselines(db);

      const b1 = getBaseline(db, 'aa:bb:cc:dd:ee:ff', 'cpu', 0);
      expect(b1!.sample_count).toBe(1);

      // Add another week's data at same hour_of_week
      insertHourlyRow('aa:bb:cc:dd:ee:ff', 'cpu', '2026-03-15T00:00:00Z', 70, 10);
      computeBaselines(db);

      const b2 = getBaseline(db, 'aa:bb:cc:dd:ee:ff', 'cpu', 0);
      expect(b2!.sample_count).toBe(2);
      expect(b2!.avg_value).toBe(60); // (50+70)/2
    });
  });

  describe('getBaseline', () => {
    it('returns null for non-existent baseline', () => {
      expect(getBaseline(db, 'xx:xx:xx:xx:xx:xx', 'cpu', 0)).toBeNull();
    });

    it('returns BaselineProfile with correct fields', () => {
      insertHourlyRow('aa:bb:cc:dd:ee:ff', 'mem', '2026-03-08T05:00:00Z', 42, 10);
      computeBaselines(db);

      const b = getBaseline(db, 'aa:bb:cc:dd:ee:ff', 'mem', 5);
      expect(b).toEqual(expect.objectContaining({
        device_mac: 'aa:bb:cc:dd:ee:ff',
        metric: 'mem',
        hour_of_week: 5,
        avg_value: 42,
        sample_count: 1,
      }));
    });
  });

  describe('isObservationComplete', () => {
    it('returns false when no baselines exist', () => {
      expect(isObservationComplete(db)).toBe(false);
    });

    it('returns false when sample_count is below threshold', () => {
      insertHourlyRow('aa:bb:cc:dd:ee:ff', 'cpu', '2026-03-08T00:00:00Z', 50, 10);
      computeBaselines(db);

      // Default threshold is 168, sample_count is 1
      expect(isObservationComplete(db)).toBe(false);
    });

    it('returns false when any baseline is below threshold', () => {
      // Directly insert baselines with varying sample counts
      db.prepare(`
        INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run('aa:bb:cc:dd:ee:ff', 'cpu', 0, 50, 5, 200, new Date().toISOString());

      db.prepare(`
        INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run('aa:bb:cc:dd:ee:ff', 'cpu', 1, 50, 5, 10, new Date().toISOString()); // Below threshold

      expect(isObservationComplete(db)).toBe(false);
    });

    it('returns true when all baselines meet threshold', () => {
      db.prepare(`
        INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run('aa:bb:cc:dd:ee:ff', 'cpu', 0, 50, 5, 200, new Date().toISOString());

      db.prepare(`
        INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run('aa:bb:cc:dd:ee:ff', 'cpu', 1, 50, 5, 180, new Date().toISOString());

      expect(isObservationComplete(db)).toBe(true);
    });

    it('respects custom minSampleCount parameter', () => {
      insertHourlyRow('aa:bb:cc:dd:ee:ff', 'cpu', '2026-03-08T00:00:00Z', 50, 10);
      computeBaselines(db);

      // With threshold of 1, observation should be complete
      expect(isObservationComplete(db, 1)).toBe(true);
      // With default threshold (168), still incomplete
      expect(isObservationComplete(db)).toBe(false);
    });
  });
});
