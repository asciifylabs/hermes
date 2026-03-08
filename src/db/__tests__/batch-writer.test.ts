import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { BatchWriter } from '../batch-writer.js';
import { initDatabase } from '../connection.js';
import { createTables } from '../schema.js';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';

function tmpDbPath(): string {
  return path.join(os.tmpdir(), `sentinel-bw-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
}

interface TelemetryRow {
  device_mac: string;
  metric: string;
  value: number;
  timestamp: string;
}

describe('BatchWriter', () => {
  let db: ReturnType<typeof initDatabase>;
  let dbPath: string;

  beforeEach(() => {
    vi.useFakeTimers();
    dbPath = tmpDbPath();
    db = initDatabase(dbPath);
    createTables(db);
  });

  afterEach(() => {
    vi.useRealTimers();
    try { db.close(); } catch {}
    try { fs.unlinkSync(dbPath); } catch {}
    try { fs.unlinkSync(dbPath + '-wal'); } catch {}
    try { fs.unlinkSync(dbPath + '-shm'); } catch {}
  });

  const columns = ['device_mac', 'metric', 'value', 'timestamp'] as const;

  function makeRow(i: number): TelemetryRow {
    return {
      device_mac: 'aa:bb:cc:dd:ee:ff',
      metric: 'cpu',
      value: i,
      timestamp: new Date(2026, 0, 1, 0, 0, i).toISOString(),
    };
  }

  function rowCount(): number {
    return (db.prepare('SELECT COUNT(*) as cnt FROM telemetry_raw').get() as { cnt: number }).cnt;
  }

  it('flushes when buffer reaches batchSize', () => {
    const writer = new BatchWriter<TelemetryRow>(db, 'telemetry_raw', [...columns], 100, 60000);

    for (let i = 0; i < 100; i++) {
      writer.add(makeRow(i));
    }

    expect(rowCount()).toBe(100);
    writer.close();
  });

  it('flushes remaining items on timer interval', () => {
    const writer = new BatchWriter<TelemetryRow>(db, 'telemetry_raw', [...columns], 100, 5000);

    for (let i = 0; i < 50; i++) {
      writer.add(makeRow(i));
    }

    expect(rowCount()).toBe(0); // Not flushed yet (below batchSize)

    vi.advanceTimersByTime(5000);

    expect(rowCount()).toBe(50);
    writer.close();
  });

  it('flush is a no-op when buffer is empty', () => {
    const writer = new BatchWriter<TelemetryRow>(db, 'telemetry_raw', [...columns], 100, 60000);
    expect(() => writer.flush()).not.toThrow();
    expect(rowCount()).toBe(0);
    writer.close();
  });

  it('close() flushes remaining items and clears timer', () => {
    const writer = new BatchWriter<TelemetryRow>(db, 'telemetry_raw', [...columns], 100, 60000);

    for (let i = 0; i < 30; i++) {
      writer.add(makeRow(i));
    }

    expect(rowCount()).toBe(0);
    writer.close();
    expect(rowCount()).toBe(30);
  });

  it('batch insert of 1000 rows completes in a single transaction efficiently', () => {
    vi.useRealTimers(); // Need real timers for perf measurement
    const writer = new BatchWriter<TelemetryRow>(db, 'telemetry_raw', [...columns], 1000, 60000);

    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      writer.add(makeRow(i));
    }
    const elapsed = performance.now() - start;

    expect(rowCount()).toBe(1000);
    expect(elapsed).toBeLessThan(500); // Should be well under 100ms, but allow slack for CI
    writer.close();
  });
});
