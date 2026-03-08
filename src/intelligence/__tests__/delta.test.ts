import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import {
  captureSnapshot,
  computeDelta,
  hashRecommendation,
  type AnalysisSnapshot,
} from '../delta.js';
import { SYSTEM_PROMPT, buildAnalysisPrompt } from '../prompts.js';

function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  createTables(db);
  return db;
}

describe('delta', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = createTestDb();
  });

  afterEach(() => {
    db.close();
  });

  describe('captureSnapshot', () => {
    it('returns snapshot with zero counts for empty database', () => {
      const snap = captureSnapshot(db);
      expect(snap.deviceCount).toBe(0);
      expect(snap.clientCount).toBe(0);
      expect(snap.alarmHashes).toEqual([]);
      expect(snap.metricDigest).toEqual({});
      expect(snap.timestamp).toBeDefined();
    });

    it('counts devices from devices table', () => {
      db.prepare(
        'INSERT INTO devices (mac, name, type, model, firmware, last_seen) VALUES (?, ?, ?, ?, ?, ?)',
      ).run('aa:bb:cc:dd:ee:01', 'AP-1', 'uap', 'U6-Pro', '7.1.0', '2026-03-08T12:00:00Z');
      db.prepare(
        'INSERT INTO devices (mac, name, type, model, firmware, last_seen) VALUES (?, ?, ?, ?, ?, ?)',
      ).run('aa:bb:cc:dd:ee:02', 'AP-2', 'uap', 'U6-LR', '7.1.0', '2026-03-08T12:00:00Z');

      const snap = captureSnapshot(db);
      expect(snap.deviceCount).toBe(2);
    });

    it('captures alarm hashes from recent alarm entries', () => {
      const recent = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      db.prepare(
        'INSERT INTO telemetry_raw (device_mac, metric, value, timestamp) VALUES (?, ?, ?, ?)',
      ).run('aa:bb:cc:dd:ee:01', 'alarm_intrusion', 1, recent);
      db.prepare(
        'INSERT INTO telemetry_raw (device_mac, metric, value, timestamp) VALUES (?, ?, ?, ?)',
      ).run('aa:bb:cc:dd:ee:01', 'alarm_rogue_ap', 1, recent);

      const snap = captureSnapshot(db);
      expect(snap.alarmHashes.length).toBe(2);
    });
  });

  describe('computeDelta', () => {
    it('returns initial analysis message when previous is null', () => {
      const current: AnalysisSnapshot = {
        timestamp: new Date().toISOString(),
        deviceCount: 5,
        clientCount: 10,
        alarmHashes: [],
        metricDigest: {},
      };
      const result = computeDelta(null, current);
      expect(result).toContain('Initial analysis');
    });

    it('returns no significant changes for identical snapshots', () => {
      const snap: AnalysisSnapshot = {
        timestamp: new Date().toISOString(),
        deviceCount: 5,
        clientCount: 10,
        alarmHashes: ['abc123'],
        metricDigest: { channel_utilization: 45 },
      };
      const result = computeDelta(snap, snap);
      expect(result).toContain('No significant changes');
    });

    it('detects device count changes', () => {
      const prev: AnalysisSnapshot = {
        timestamp: new Date().toISOString(),
        deviceCount: 5,
        clientCount: 10,
        alarmHashes: [],
        metricDigest: {},
      };
      const curr: AnalysisSnapshot = {
        timestamp: new Date().toISOString(),
        deviceCount: 7,
        clientCount: 10,
        alarmHashes: [],
        metricDigest: {},
      };
      const result = computeDelta(prev, curr);
      expect(result.toLowerCase()).toContain('device');
      expect(result).toContain('5');
      expect(result).toContain('7');
    });

    it('detects new alarm hashes', () => {
      const prev: AnalysisSnapshot = {
        timestamp: new Date().toISOString(),
        deviceCount: 5,
        clientCount: 10,
        alarmHashes: ['alarm1'],
        metricDigest: {},
      };
      const curr: AnalysisSnapshot = {
        timestamp: new Date().toISOString(),
        deviceCount: 5,
        clientCount: 10,
        alarmHashes: ['alarm1', 'alarm2', 'alarm3'],
        metricDigest: {},
      };
      const result = computeDelta(prev, curr);
      expect(result).toContain('alarm');
      expect(result).toContain('2');
    });

    it('detects significant metric shifts (>20%)', () => {
      const prev: AnalysisSnapshot = {
        timestamp: new Date().toISOString(),
        deviceCount: 5,
        clientCount: 10,
        alarmHashes: [],
        metricDigest: { channel_utilization: 50 },
      };
      const curr: AnalysisSnapshot = {
        timestamp: new Date().toISOString(),
        deviceCount: 5,
        clientCount: 10,
        alarmHashes: [],
        metricDigest: { channel_utilization: 75 },
      };
      const result = computeDelta(prev, curr);
      expect(result).toContain('channel_utilization');
    });
  });

  describe('hashRecommendation', () => {
    it('produces consistent hashes for same input', () => {
      const hash1 = hashRecommendation('rf', ['aa:bb:cc:dd:ee:01'], 'High utilization');
      const hash2 = hashRecommendation('rf', ['aa:bb:cc:dd:ee:01'], 'High utilization');
      expect(hash1).toBe(hash2);
    });

    it('produces different hashes for different inputs', () => {
      const hash1 = hashRecommendation('rf', ['aa:bb:cc:dd:ee:01'], 'High utilization');
      const hash2 = hashRecommendation('security', ['aa:bb:cc:dd:ee:01'], 'Unknown client');
      expect(hash1).not.toBe(hash2);
    });

    it('sorts affected devices for consistent hashing', () => {
      const hash1 = hashRecommendation('rf', ['bb:cc', 'aa:bb'], 'Test');
      const hash2 = hashRecommendation('rf', ['aa:bb', 'bb:cc'], 'Test');
      expect(hash1).toBe(hash2);
    });

    it('returns a hex string', () => {
      const hash = hashRecommendation('rf', [], 'Test');
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    });
  });
});

describe('prompts', () => {
  describe('SYSTEM_PROMPT', () => {
    it('is an array of text blocks', () => {
      expect(Array.isArray(SYSTEM_PROMPT)).toBe(true);
      expect(SYSTEM_PROMPT.length).toBeGreaterThan(0);
    });

    it('has cache_control on the text block', () => {
      const textBlock = SYSTEM_PROMPT.find((b: { type: string }) => b.type === 'text');
      expect(textBlock).toBeDefined();
      expect((textBlock as { cache_control?: { type: string } }).cache_control).toEqual({
        type: 'ephemeral',
      });
    });

    it('contains network analysis context', () => {
      const textBlock = SYSTEM_PROMPT.find((b: { type: string }) => b.type === 'text') as {
        text: string;
      };
      expect(textBlock.text).toContain('network');
    });
  });

  describe('buildAnalysisPrompt', () => {
    it('includes analysis type in prompt', () => {
      const result = buildAnalysisPrompt('No changes', 'rf');
      expect(result).toContain('rf');
    });

    it('includes delta information', () => {
      const delta = 'Device count changed from 5 to 7';
      const result = buildAnalysisPrompt(delta, 'comprehensive');
      expect(result).toContain(delta);
    });

    it('asks for JSON recommendations', () => {
      const result = buildAnalysisPrompt('No changes', 'security');
      expect(result).toContain('JSON');
    });
  });
});
