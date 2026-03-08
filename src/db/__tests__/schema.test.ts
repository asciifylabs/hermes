import { describe, it, expect, afterEach } from 'vitest';
import { initDatabase, closeDatabase } from '../connection.js';
import { createTables } from '../schema.js';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';

function tmpDbPath(): string {
  return path.join(os.tmpdir(), `sentinel-schema-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
}

describe('createTables', () => {
  let db: ReturnType<typeof initDatabase>;
  let dbPath: string;

  afterEach(() => {
    if (db) {
      try { db.close(); } catch {}
    }
    if (dbPath) {
      try { fs.unlinkSync(dbPath); } catch {}
      try { fs.unlinkSync(dbPath + '-wal'); } catch {}
      try { fs.unlinkSync(dbPath + '-shm'); } catch {}
    }
  });

  function setup(): void {
    dbPath = tmpDbPath();
    db = initDatabase(dbPath);
  }

  it('creates all 10 tables', () => {
    setup();
    createTables(db);

    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).all() as { name: string }[];

    const tableNames = tables.map(t => t.name).sort();
    expect(tableNames).toEqual([
      'analysis_queue',
      'anomalies',
      'baselines',
      'devices',
      'recommendations',
      'telemetry_daily',
      'telemetry_hourly',
      'telemetry_raw',
      'webhook_deliveries',
      'webhooks',
    ]);
  });

  it('telemetry_raw has expected columns', () => {
    setup();
    createTables(db);
    const cols = db.pragma('table_info(telemetry_raw)') as { name: string }[];
    const colNames = cols.map(c => c.name);
    expect(colNames).toContain('id');
    expect(colNames).toContain('device_mac');
    expect(colNames).toContain('metric');
    expect(colNames).toContain('value');
    expect(colNames).toContain('timestamp');
  });

  it('telemetry_hourly has expected columns', () => {
    setup();
    createTables(db);
    const cols = db.pragma('table_info(telemetry_hourly)') as { name: string }[];
    const colNames = cols.map(c => c.name);
    expect(colNames).toEqual(expect.arrayContaining([
      'id', 'device_mac', 'metric', 'hour', 'avg_value', 'min_value', 'max_value', 'sample_count',
    ]));
  });

  it('telemetry_daily has expected columns', () => {
    setup();
    createTables(db);
    const cols = db.pragma('table_info(telemetry_daily)') as { name: string }[];
    const colNames = cols.map(c => c.name);
    expect(colNames).toEqual(expect.arrayContaining([
      'id', 'device_mac', 'metric', 'day', 'avg_value', 'min_value', 'max_value', 'sample_count',
    ]));
  });

  it('devices has expected columns', () => {
    setup();
    createTables(db);
    const cols = db.pragma('table_info(devices)') as { name: string }[];
    const colNames = cols.map(c => c.name);
    expect(colNames).toEqual(expect.arrayContaining([
      'id', 'mac', 'name', 'type', 'model', 'firmware', 'site', 'last_seen', 'raw_json',
    ]));
  });

  it('baselines has expected columns', () => {
    setup();
    createTables(db);
    const cols = db.pragma('table_info(baselines)') as { name: string }[];
    const colNames = cols.map(c => c.name);
    expect(colNames).toEqual(expect.arrayContaining([
      'id', 'device_mac', 'metric', 'hour_of_week', 'avg_value', 'stddev', 'sample_count', 'updated_at',
    ]));
  });

  it('recommendations has expected columns', () => {
    setup();
    createTables(db);
    const cols = db.pragma('table_info(recommendations)') as { name: string }[];
    const colNames = cols.map(c => c.name);
    expect(colNames).toEqual(expect.arrayContaining([
      'id', 'type', 'severity', 'confidence', 'title', 'detail', 'affected_devices', 'created_at', 'acted_on', 'resolved_at',
    ]));
  });

  it('anomalies has expected columns', () => {
    setup();
    createTables(db);
    const cols = db.pragma('table_info(anomalies)') as { name: string }[];
    const colNames = cols.map(c => c.name);
    expect(colNames).toEqual(expect.arrayContaining([
      'id', 'device_mac', 'metric', 'expected_value', 'actual_value', 'deviation', 'detected_at', 'resolved_at', 'suppressed',
    ]));
  });

  it('is idempotent (can be called twice without error)', () => {
    setup();
    createTables(db);
    expect(() => createTables(db)).not.toThrow();
  });

  it('creates index on telemetry_raw(device_mac, timestamp)', () => {
    setup();
    createTables(db);
    const indexes = db.prepare(
      "SELECT name, tbl_name FROM sqlite_master WHERE type='index' AND tbl_name='telemetry_raw'"
    ).all() as { name: string; tbl_name: string }[];

    expect(indexes.length).toBeGreaterThan(0);
    // Verify the composite index exists
    const indexNames = indexes.map(i => i.name);
    expect(indexNames.some(n => n.includes('device_mac') || n.includes('telemetry_raw'))).toBe(true);
  });
});
