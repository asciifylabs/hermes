import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { createTools } from '../tools.js';

function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  createTables(db);
  return db;
}

function seedMinimalData(db: Database.Database): void {
  db.prepare(
    'INSERT INTO devices (mac, name, type, model, firmware, last_seen) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('aa:bb:cc:dd:ee:01', 'AP-Test', 'uap', 'U6-Pro', '7.1.0', '2026-03-08T12:00:00Z');

  const recent = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO telemetry_raw (device_mac, metric, value, timestamp) VALUES (?, ?, ?, ?)'
  ).run('aa:bb:cc:dd:ee:01', 'channel_utilization', 45.0, recent);

  db.prepare(
    'INSERT INTO telemetry_hourly (device_mac, metric, hour, avg_value, min_value, max_value, sample_count) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run('aa:bb:cc:dd:ee:01', 'client_count', recent.slice(0, 13) + ':00:00Z', 10, 5, 15, 12);

  db.prepare(
    'INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('aa:bb:cc:dd:ee:01', 'channel_utilization', 36, 30.0, 5.0, 200);

  db.prepare(
    'INSERT INTO anomalies (device_mac, metric, expected_value, actual_value, deviation, detected_at, suppressed) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run('aa:bb:cc:dd:ee:01', 'channel_utilization', 30.0, 78.0, 9.6, recent, 0);
}

const EXPECTED_TOOL_NAMES = [
  'query_devices',
  'query_rf_metrics',
  'query_security_data',
  'query_capacity_data',
  'query_baselines',
  'query_anomalies',
  'query_topology_changes',
];

describe('createTools', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = createTestDb();
    seedMinimalData(db);
  });

  afterEach(() => {
    db.close();
  });

  it('returns array of 7 tools', () => {
    const tools = createTools(db);
    expect(tools).toHaveLength(7);
  });

  it('each tool has name, description, and input_schema', () => {
    const tools = createTools(db);
    for (const tool of tools) {
      expect(tool).toHaveProperty('name');
      expect(tool).toHaveProperty('description');
      expect(tool).toHaveProperty('input_schema');
    }
  });

  it('tools have expected names', () => {
    const tools = createTools(db);
    const names = tools.map(t => t.name);
    for (const expected of EXPECTED_TOOL_NAMES) {
      expect(names).toContain(expected);
    }
  });

  it('each tool has a run function', () => {
    const tools = createTools(db);
    for (const tool of tools) {
      expect(typeof tool.run).toBe('function');
    }
  });

  it('last tool has cache_control for prompt caching', () => {
    const tools = createTools(db);
    const lastTool = tools[tools.length - 1]!;
    expect(lastTool).toHaveProperty('cache_control');
    expect((lastTool as any).cache_control).toEqual({ type: 'ephemeral' });
  });

  it('query_devices tool returns JSON string when called', async () => {
    const tools = createTools(db);
    const deviceTool = tools.find(t => t.name === 'query_devices')!;
    const result = await deviceTool.run({ limit: 10 });
    expect(typeof result).toBe('string');
    const parsed = JSON.parse(result as string);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBeGreaterThan(0);
    expect(parsed[0]).toHaveProperty('mac');
  });

  it('query_rf_metrics tool returns JSON string when called', async () => {
    const tools = createTools(db);
    const rfTool = tools.find(t => t.name === 'query_rf_metrics')!;
    const result = await rfTool.run({ hours_back: 2 });
    expect(typeof result).toBe('string');
    const parsed = JSON.parse(result as string);
    expect(Array.isArray(parsed)).toBe(true);
  });

  it('query_security_data tool returns JSON with expected shape', async () => {
    const tools = createTools(db);
    const secTool = tools.find(t => t.name === 'query_security_data')!;
    const result = await secTool.run({});
    const parsed = JSON.parse(result as string);
    expect(parsed).toHaveProperty('unknown_clients');
    expect(parsed).toHaveProperty('alarm_patterns');
    expect(parsed).toHaveProperty('network_config');
  });

  it('query_capacity_data tool returns JSON with expected shape', async () => {
    const tools = createTools(db);
    const capTool = tools.find(t => t.name === 'query_capacity_data')!;
    const result = await capTool.run({});
    const parsed = JSON.parse(result as string);
    expect(parsed).toHaveProperty('ap_client_counts');
    expect(parsed).toHaveProperty('bandwidth_trends');
  });

  it('query_baselines tool returns JSON array', async () => {
    const tools = createTools(db);
    const blTool = tools.find(t => t.name === 'query_baselines')!;
    const result = await blTool.run({});
    const parsed = JSON.parse(result as string);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBeGreaterThan(0);
  });

  it('query_anomalies tool returns JSON array', async () => {
    const tools = createTools(db);
    const anTool = tools.find(t => t.name === 'query_anomalies')!;
    const result = await anTool.run({ hours_back: 2 });
    const parsed = JSON.parse(result as string);
    expect(Array.isArray(parsed)).toBe(true);
  });

  it('query_topology_changes tool returns JSON array', async () => {
    const tools = createTools(db);
    const topoTool = tools.find(t => t.name === 'query_topology_changes')!;
    const result = await topoTool.run({});
    const parsed = JSON.parse(result as string);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBeGreaterThan(0);
  });

  it('tool descriptions are descriptive', () => {
    const tools = createTools(db);
    for (const tool of tools) {
      expect(tool.description!.length).toBeGreaterThan(20);
    }
  });
});
