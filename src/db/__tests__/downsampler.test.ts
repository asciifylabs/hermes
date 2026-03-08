import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { downsampleToHourly, downsampleToDaily } from '../downsampler.js';
import { initDatabase } from '../connection.js';
import { createTables } from '../schema.js';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';

function tmpDbPath(): string {
  return path.join(os.tmpdir(), `sentinel-ds-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
}

describe('downsampleToHourly', () => {
  let db: ReturnType<typeof initDatabase>;
  let dbPath: string;

  beforeEach(() => {
    dbPath = tmpDbPath();
    db = initDatabase(dbPath);
    createTables(db);
  });

  afterEach(() => {
    try { db.close(); } catch {}
    try { fs.unlinkSync(dbPath); } catch {}
    try { fs.unlinkSync(dbPath + '-wal'); } catch {}
    try { fs.unlinkSync(dbPath + '-shm'); } catch {}
  });

  function insertRaw(device: string, metric: string, value: number, timestamp: string): void {
    db.prepare('INSERT INTO telemetry_raw (device_mac, metric, value, timestamp) VALUES (?, ?, ?, ?)')
      .run(device, metric, value, timestamp);
  }

  function rawCount(): number {
    return (db.prepare('SELECT COUNT(*) as cnt FROM telemetry_raw').get() as { cnt: number }).cnt;
  }

  function hourlyCount(): number {
    return (db.prepare('SELECT COUNT(*) as cnt FROM telemetry_hourly').get() as { cnt: number }).cnt;
  }

  it('aggregates raw data into hourly rows with correct avg/min/max/count', () => {
    // Insert 12 rows across 2 hours for same device+metric
    // Hour 1: 6 values (10, 20, 30, 40, 50, 60) -> avg=35, min=10, max=60, count=6
    // Hour 2: 6 values (100, 200, 300, 400, 500, 600) -> avg=350, min=100, max=600, count=6
    const baseDate = new Date();
    baseDate.setDate(baseDate.getDate() - 3); // 3 days ago (older than cutoff=1)

    for (let i = 0; i < 6; i++) {
      const ts = new Date(baseDate);
      ts.setHours(10, i * 10, 0, 0);
      insertRaw('aa:bb:cc:dd:ee:ff', 'cpu', (i + 1) * 10, ts.toISOString());
    }

    for (let i = 0; i < 6; i++) {
      const ts = new Date(baseDate);
      ts.setHours(11, i * 10, 0, 0);
      insertRaw('aa:bb:cc:dd:ee:ff', 'cpu', (i + 1) * 100, ts.toISOString());
    }

    const aggregated = downsampleToHourly(db, 1);

    expect(aggregated).toBe(12); // 12 raw rows processed
    expect(hourlyCount()).toBe(2);
    expect(rawCount()).toBe(0); // Raw rows deleted after aggregation

    const hourlyRows = db.prepare('SELECT * FROM telemetry_hourly ORDER BY hour').all() as {
      device_mac: string;
      metric: string;
      hour: string;
      avg_value: number;
      min_value: number;
      max_value: number;
      sample_count: number;
    }[];

    expect(hourlyRows[0].avg_value).toBeCloseTo(35);
    expect(hourlyRows[0].min_value).toBe(10);
    expect(hourlyRows[0].max_value).toBe(60);
    expect(hourlyRows[0].sample_count).toBe(6);

    expect(hourlyRows[1].avg_value).toBeCloseTo(350);
    expect(hourlyRows[1].min_value).toBe(100);
    expect(hourlyRows[1].max_value).toBe(600);
    expect(hourlyRows[1].sample_count).toBe(6);
  });

  it('deletes raw rows after aggregation', () => {
    const baseDate = new Date();
    baseDate.setDate(baseDate.getDate() - 3);
    baseDate.setHours(10, 0, 0, 0);

    insertRaw('aa:bb:cc:dd:ee:ff', 'cpu', 42, baseDate.toISOString());

    expect(rawCount()).toBe(1);
    downsampleToHourly(db, 1);
    expect(rawCount()).toBe(0);
  });

  it('is idempotent (re-running does not duplicate hourly rows)', () => {
    const baseDate = new Date();
    baseDate.setDate(baseDate.getDate() - 3);
    baseDate.setHours(10, 0, 0, 0);

    insertRaw('aa:bb:cc:dd:ee:ff', 'cpu', 42, baseDate.toISOString());

    downsampleToHourly(db, 1);
    expect(hourlyCount()).toBe(1);

    // Run again -- no raw data left, should not duplicate
    downsampleToHourly(db, 1);
    expect(hourlyCount()).toBe(1);
  });

  it('does not aggregate raw data within the cutoff window', () => {
    const recentDate = new Date();
    recentDate.setHours(recentDate.getHours() - 1); // 1 hour ago (within cutoff of 1 day)

    insertRaw('aa:bb:cc:dd:ee:ff', 'cpu', 42, recentDate.toISOString());

    const aggregated = downsampleToHourly(db, 1);
    expect(aggregated).toBe(0);
    expect(rawCount()).toBe(1); // Raw data preserved
    expect(hourlyCount()).toBe(0);
  });
});

describe('downsampleToDaily', () => {
  let db: ReturnType<typeof initDatabase>;
  let dbPath: string;

  beforeEach(() => {
    dbPath = tmpDbPath();
    db = initDatabase(dbPath);
    createTables(db);
  });

  afterEach(() => {
    try { db.close(); } catch {}
    try { fs.unlinkSync(dbPath); } catch {}
    try { fs.unlinkSync(dbPath + '-wal'); } catch {}
    try { fs.unlinkSync(dbPath + '-shm'); } catch {}
  });

  function insertHourly(device: string, metric: string, hour: string, avg: number, min: number, max: number, count: number): void {
    db.prepare('INSERT INTO telemetry_hourly (device_mac, metric, hour, avg_value, min_value, max_value, sample_count) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(device, metric, hour, avg, min, max, count);
  }

  function hourlyCount(): number {
    return (db.prepare('SELECT COUNT(*) as cnt FROM telemetry_hourly').get() as { cnt: number }).cnt;
  }

  function dailyCount(): number {
    return (db.prepare('SELECT COUNT(*) as cnt FROM telemetry_daily').get() as { cnt: number }).cnt;
  }

  it('aggregates hourly data into daily rows', () => {
    const baseDate = new Date();
    baseDate.setDate(baseDate.getDate() - 5); // 5 days ago

    // Insert 3 hourly rows for same day
    for (let h = 0; h < 3; h++) {
      const hourTs = new Date(baseDate);
      hourTs.setHours(h, 0, 0, 0);
      insertHourly('aa:bb:cc:dd:ee:ff', 'cpu', hourTs.toISOString(), 30 + h * 10, 20 + h * 10, 40 + h * 10, 12);
    }
    // avg of avgs: (30+40+50)/3 = 40, min of mins: 20, max of maxes: 60, sum of counts: 36

    const aggregated = downsampleToDaily(db, 1);

    expect(aggregated).toBe(3);
    expect(dailyCount()).toBe(1);
    expect(hourlyCount()).toBe(0); // Hourly rows deleted

    const dailyRows = db.prepare('SELECT * FROM telemetry_daily').all() as {
      avg_value: number;
      min_value: number;
      max_value: number;
      sample_count: number;
    }[];

    expect(dailyRows[0].avg_value).toBeCloseTo(40);
    expect(dailyRows[0].min_value).toBe(20);
    expect(dailyRows[0].max_value).toBe(60);
    expect(dailyRows[0].sample_count).toBe(36);
  });

  it('is idempotent', () => {
    const baseDate = new Date();
    baseDate.setDate(baseDate.getDate() - 5);
    baseDate.setHours(10, 0, 0, 0);

    insertHourly('aa:bb:cc:dd:ee:ff', 'cpu', baseDate.toISOString(), 50, 40, 60, 12);

    downsampleToDaily(db, 1);
    expect(dailyCount()).toBe(1);

    downsampleToDaily(db, 1);
    expect(dailyCount()).toBe(1);
  });
});
