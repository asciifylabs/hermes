import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { createToolHandlers } from '../tool-handlers.js';
import type { ToolHandlers } from '../types.js';

function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  createTables(db);
  return db;
}

function seedDevices(db: Database.Database): void {
  const stmt = db.prepare(
    'INSERT INTO devices (mac, name, type, model, firmware, last_seen) VALUES (?, ?, ?, ?, ?, ?)'
  );
  stmt.run('aa:bb:cc:dd:ee:01', 'AP-Living-Room', 'uap', 'U6-Pro', '7.1.0', '2026-03-08T12:00:00Z');
  stmt.run('aa:bb:cc:dd:ee:02', 'AP-Office', 'uap', 'U6-LR', '7.1.0', '2026-03-08T11:00:00Z');
  stmt.run('aa:bb:cc:dd:ee:03', 'Switch-Main', 'usw', 'USW-24', '7.0.0', '2026-03-08T10:00:00Z');
  stmt.run('aa:bb:cc:dd:ee:04', 'Gateway', 'ugw', 'UDM-Pro', '4.0.0', '2026-03-08T09:00:00Z');
}

function seedTelemetryRaw(db: Database.Database): void {
  const stmt = db.prepare(
    'INSERT INTO telemetry_raw (device_mac, metric, value, timestamp) VALUES (?, ?, ?, ?)'
  );
  const now = new Date();
  const recent = new Date(now.getTime() - 30 * 60 * 1000).toISOString(); // 30 min ago

  // RF metrics for AP-Living-Room
  stmt.run('aa:bb:cc:dd:ee:01', 'channel_utilization', 45.2, recent);
  stmt.run('aa:bb:cc:dd:ee:01', 'satisfaction', 92.0, recent);
  stmt.run('aa:bb:cc:dd:ee:01', 'tx_retries', 3.5, recent);
  stmt.run('aa:bb:cc:dd:ee:01', 'noise_floor', -95.0, recent);

  // RF metrics for AP-Office
  stmt.run('aa:bb:cc:dd:ee:02', 'channel_utilization', 78.0, recent);
  stmt.run('aa:bb:cc:dd:ee:02', 'satisfaction', 65.0, recent);

  // Client signal data (simulating unknown clients)
  stmt.run('ff:ff:ff:00:00:01', 'client_signal', -55.0, recent);
  stmt.run('ff:ff:ff:00:00:02', 'client_signal', -70.0, recent);

  // Alarm-like data
  stmt.run('aa:bb:cc:dd:ee:01', 'alarm_intrusion', 1.0, recent);
  stmt.run('aa:bb:cc:dd:ee:01', 'alarm_intrusion', 1.0, recent);
  stmt.run('aa:bb:cc:dd:ee:02', 'alarm_connectivity', 1.0, recent);

  // Network config data
  stmt.run('aa:bb:cc:dd:ee:04', 'network_default', 1.0, recent);
  stmt.run('aa:bb:cc:dd:ee:04', 'network_iot', 100.0, recent);
}

function seedTelemetryHourly(db: Database.Database): void {
  const stmt = db.prepare(
    'INSERT INTO telemetry_hourly (device_mac, metric, hour, avg_value, min_value, max_value, sample_count) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const hour = new Date(Date.now() - 30 * 60 * 1000).toISOString().slice(0, 13) + ':00:00Z';

  stmt.run('aa:bb:cc:dd:ee:01', 'client_count', hour, 15.0, 10.0, 22.0, 12);
  stmt.run('aa:bb:cc:dd:ee:02', 'client_count', hour, 8.0, 5.0, 12.0, 12);
  stmt.run('aa:bb:cc:dd:ee:01', 'tx_bytes', hour, 5000000.0, 1000000.0, 10000000.0, 12);
  stmt.run('aa:bb:cc:dd:ee:02', 'tx_bytes', hour, 3000000.0, 500000.0, 6000000.0, 12);
}

function currentHourOfWeek(): number {
  const now = new Date();
  return now.getUTCDay() * 24 + now.getUTCHours();
}

function seedBaselines(db: Database.Database): void {
  const stmt = db.prepare(
    'INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const how = currentHourOfWeek();
  stmt.run('aa:bb:cc:dd:ee:01', 'channel_utilization', how, 30.0, 5.0, 200, '2026-03-07T12:00:00Z');
  stmt.run('aa:bb:cc:dd:ee:01', 'satisfaction', how, 95.0, 2.0, 200, '2026-03-07T12:00:00Z');
  stmt.run('aa:bb:cc:dd:ee:02', 'channel_utilization', how, 40.0, 8.0, 150, '2026-03-07T12:00:00Z');
}

function seedAnomalies(db: Database.Database): void {
  const stmt = db.prepare(
    'INSERT INTO anomalies (device_mac, metric, expected_value, actual_value, deviation, detected_at, resolved_at, suppressed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const recent = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();

  stmt.run('aa:bb:cc:dd:ee:01', 'channel_utilization', 30.0, 78.0, 9.6, recent, null, 0);
  stmt.run('aa:bb:cc:dd:ee:02', 'satisfaction', 95.0, 40.0, 27.5, recent, null, 1);
  stmt.run('aa:bb:cc:dd:ee:01', 'tx_retries', 2.0, 15.0, 6.5, old, old, 0);
}

describe('createToolHandlers', () => {
  let db: Database.Database;
  let handlers: ToolHandlers;

  beforeEach(() => {
    db = createTestDb();
    seedDevices(db);
    seedTelemetryRaw(db);
    seedTelemetryHourly(db);
    seedBaselines(db);
    seedAnomalies(db);
    handlers = createToolHandlers(db);
  });

  afterEach(() => {
    db.close();
  });

  describe('queryDevices', () => {
    it('returns all devices when no filter specified', () => {
      const result = handlers.queryDevices({});
      expect(result).toHaveLength(4);
      expect(result[0]).toHaveProperty('mac');
      expect(result[0]).toHaveProperty('name');
      expect(result[0]).toHaveProperty('type');
      expect(result[0]).toHaveProperty('model');
      expect(result[0]).toHaveProperty('firmware');
      expect(result[0]).toHaveProperty('last_seen');
    });

    it('filters by device type', () => {
      const result = handlers.queryDevices({ type: 'uap' });
      expect(result).toHaveLength(2);
      expect(result.every(d => d.type === 'uap')).toBe(true);
    });

    it('respects limit parameter', () => {
      const result = handlers.queryDevices({ limit: 2 });
      expect(result).toHaveLength(2);
    });

    it('orders by last_seen descending', () => {
      const result = handlers.queryDevices({});
      const timestamps = result.map(d => d.last_seen).filter(Boolean) as string[];
      for (let i = 1; i < timestamps.length; i++) {
        expect(timestamps[i]! <= timestamps[i - 1]!).toBe(true);
      }
    });
  });

  describe('queryRfMetrics', () => {
    it('returns RF metrics for all APs', () => {
      const result = handlers.queryRfMetrics({ hours_back: 2 });
      expect(result.length).toBeGreaterThan(0);
      expect(result[0]).toHaveProperty('device_mac');
      expect(result[0]).toHaveProperty('metric');
      expect(result[0]).toHaveProperty('value');
      expect(result[0]).toHaveProperty('timestamp');
    });

    it('filters by device_mac', () => {
      const result = handlers.queryRfMetrics({ device_mac: 'aa:bb:cc:dd:ee:01', hours_back: 2 });
      expect(result.every(r => r.device_mac === 'aa:bb:cc:dd:ee:01')).toBe(true);
    });

    it('includes baseline data when requested', () => {
      const result = handlers.queryRfMetrics({ hours_back: 2, include_baselines: true });
      // Some rows should have baseline data from the baselines table
      const withBaseline = result.filter(r => r.baseline_avg !== null);
      expect(withBaseline.length).toBeGreaterThan(0);
      expect(withBaseline[0]).toHaveProperty('baseline_avg');
      expect(withBaseline[0]).toHaveProperty('baseline_stddev');
    });

    it('excludes baseline data by default', () => {
      const result = handlers.queryRfMetrics({ hours_back: 2 });
      expect(result.every(r => r.baseline_avg === null && r.baseline_stddev === null)).toBe(true);
    });
  });

  describe('querySecurityData', () => {
    it('returns unknown clients not in devices table', () => {
      const result = handlers.querySecurityData({ hours_back: 2 });
      expect(result.unknown_clients.length).toBeGreaterThan(0);
      expect(result.unknown_clients[0]).toHaveProperty('mac');
      expect(result.unknown_clients[0]).toHaveProperty('last_seen');
    });

    it('returns alarm patterns grouped by category and severity', () => {
      const result = handlers.querySecurityData({ hours_back: 2 });
      expect(result.alarm_patterns.length).toBeGreaterThan(0);
      expect(result.alarm_patterns[0]).toHaveProperty('category');
      expect(result.alarm_patterns[0]).toHaveProperty('count');
    });

    it('returns network config entries', () => {
      const result = handlers.querySecurityData({ hours_back: 2 });
      expect(result.network_config.length).toBeGreaterThan(0);
      expect(result.network_config[0]).toHaveProperty('name');
    });
  });

  describe('queryCapacityData', () => {
    it('returns AP client counts', () => {
      const result = handlers.queryCapacityData({ hours_back: 2 });
      expect(result.ap_client_counts.length).toBeGreaterThan(0);
      expect(result.ap_client_counts[0]).toHaveProperty('device_mac');
      expect(result.ap_client_counts[0]).toHaveProperty('client_count');
    });

    it('returns bandwidth trends', () => {
      const result = handlers.queryCapacityData({ hours_back: 2 });
      expect(result.bandwidth_trends.length).toBeGreaterThan(0);
      expect(result.bandwidth_trends[0]).toHaveProperty('device_mac');
      expect(result.bandwidth_trends[0]).toHaveProperty('avg_value');
      expect(result.bandwidth_trends[0]).toHaveProperty('max_value');
    });
  });

  describe('queryBaselines', () => {
    it('returns all baselines when no filter', () => {
      const result = handlers.queryBaselines({});
      expect(result).toHaveLength(3);
      expect(result[0]).toHaveProperty('device_mac');
      expect(result[0]).toHaveProperty('metric');
      expect(result[0]).toHaveProperty('hour_of_week');
      expect(result[0]).toHaveProperty('avg_value');
      expect(result[0]).toHaveProperty('stddev');
      expect(result[0]).toHaveProperty('sample_count');
    });

    it('filters by device_mac', () => {
      const result = handlers.queryBaselines({ device_mac: 'aa:bb:cc:dd:ee:01' });
      expect(result).toHaveLength(2);
      expect(result.every(b => b.device_mac === 'aa:bb:cc:dd:ee:01')).toBe(true);
    });

    it('filters by metric', () => {
      const result = handlers.queryBaselines({ metric: 'channel_utilization' });
      expect(result).toHaveLength(2);
    });

    it('filters by hour_of_week', () => {
      const result = handlers.queryBaselines({ hour_of_week: currentHourOfWeek() });
      expect(result).toHaveLength(3);
    });
  });

  describe('queryAnomalies', () => {
    it('returns recent anomalies excluding suppressed by default', () => {
      const result = handlers.queryAnomalies({ hours_back: 2 });
      expect(result.length).toBeGreaterThan(0);
      expect(result.every(a => a.suppressed === 0)).toBe(true);
    });

    it('includes suppressed anomalies when requested', () => {
      const result = handlers.queryAnomalies({ hours_back: 2, include_suppressed: true });
      expect(result.some(a => a.suppressed === 1)).toBe(true);
    });

    it('filters by hours_back', () => {
      const result = handlers.queryAnomalies({ hours_back: 2 });
      // Should not include the 48h-old anomaly
      expect(result.every(a => {
        const age = Date.now() - new Date(a.detected_at).getTime();
        return age < 2 * 60 * 60 * 1000 + 60000; // 2 hours + 1 min tolerance
      })).toBe(true);
    });

    it('returns anomaly shape with expected fields', () => {
      const result = handlers.queryAnomalies({ hours_back: 2, include_suppressed: true });
      expect(result[0]).toHaveProperty('device_mac');
      expect(result[0]).toHaveProperty('metric');
      expect(result[0]).toHaveProperty('expected_value');
      expect(result[0]).toHaveProperty('actual_value');
      expect(result[0]).toHaveProperty('deviation');
      expect(result[0]).toHaveProperty('detected_at');
    });
  });

  describe('queryTopologyChanges', () => {
    it('returns device status information', () => {
      const result = handlers.queryTopologyChanges({ hours_back: 24 });
      expect(result.length).toBeGreaterThan(0);
      expect(result[0]).toHaveProperty('device_mac');
      expect(result[0]).toHaveProperty('name');
      expect(result[0]).toHaveProperty('status');
    });

    it('classifies devices by recency', () => {
      const result = handlers.queryTopologyChanges({ hours_back: 24 });
      // All seeded devices were seen within 24h so should be 'recent'
      expect(result.some(d => d.status === 'recent')).toBe(true);
    });
  });
});
