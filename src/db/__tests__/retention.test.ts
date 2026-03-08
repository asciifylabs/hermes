import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { runRetention } from '../retention.js';
import { initDatabase } from '../connection.js';
import { createTables } from '../schema.js';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';

function tmpDbPath(): string {
  return path.join(os.tmpdir(), `sentinel-ret-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
}

describe('runRetention', () => {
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

  function insertRaw(timestamp: string): void {
    db.prepare('INSERT INTO telemetry_raw (device_mac, metric, value, timestamp) VALUES (?, ?, ?, ?)')
      .run('aa:bb:cc:dd:ee:ff', 'cpu', 50, timestamp);
  }

  function insertHourly(hour: string): void {
    db.prepare('INSERT INTO telemetry_hourly (device_mac, metric, hour, avg_value, min_value, max_value, sample_count) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('aa:bb:cc:dd:ee:ff', 'cpu', hour, 50, 40, 60, 12);
  }

  function insertDaily(day: string): void {
    db.prepare('INSERT INTO telemetry_daily (device_mac, metric, day, avg_value, min_value, max_value, sample_count) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('aa:bb:cc:dd:ee:ff', 'cpu', day, 50, 40, 60, 288);
  }

  function rawCount(): number {
    return (db.prepare('SELECT COUNT(*) as cnt FROM telemetry_raw').get() as { cnt: number }).cnt;
  }

  function hourlyCount(): number {
    return (db.prepare('SELECT COUNT(*) as cnt FROM telemetry_hourly').get() as { cnt: number }).cnt;
  }

  function dailyCount(): number {
    return (db.prepare('SELECT COUNT(*) as cnt FROM telemetry_daily').get() as { cnt: number }).cnt;
  }

  it('deletes telemetry_raw rows older than raw_days', () => {
    // Insert: 1 hour ago (keep), 2 days ago (delete), 10 days ago (delete)
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 1 * 60 * 60 * 1000).toISOString();
    const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000).toISOString();

    insertRaw(oneHourAgo);
    insertRaw(twoDaysAgo);
    insertRaw(tenDaysAgo);

    const result = runRetention(db, { raw_days: 1 });
    expect(result.raw_deleted).toBe(2);
    expect(rawCount()).toBe(1);
  });

  it('deletes telemetry_hourly rows older than hourly_days', () => {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 1 * 60 * 60 * 1000).toISOString();
    const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();

    insertHourly(oneHourAgo);
    insertHourly(twoDaysAgo);

    const result = runRetention(db, { hourly_days: 1 });
    expect(result.hourly_deleted).toBe(1);
    expect(hourlyCount()).toBe(1);
  });

  it('deletes telemetry_daily rows older than daily_days', () => {
    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 12 * 60 * 60 * 1000).toISOString(); // 12h ago (keep)
    const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();

    insertDaily(oneDayAgo);
    insertDaily(twoDaysAgo);

    const result = runRetention(db, { daily_days: 1 });
    expect(result.daily_deleted).toBe(1);
    expect(dailyCount()).toBe(1);
  });

  it('does not delete rows within retention window', () => {
    const now = new Date();
    const recentTimestamp = new Date(now.getTime() - 1 * 60 * 60 * 1000).toISOString(); // 1 hour ago

    insertRaw(recentTimestamp);
    insertHourly(recentTimestamp);
    insertDaily(recentTimestamp);

    const result = runRetention(db, { raw_days: 1, hourly_days: 1, daily_days: 1 });
    expect(result.raw_deleted).toBe(0);
    expect(result.hourly_deleted).toBe(0);
    expect(result.daily_deleted).toBe(0);
    expect(rawCount()).toBe(1);
    expect(hourlyCount()).toBe(1);
    expect(dailyCount()).toBe(1);
  });
});
