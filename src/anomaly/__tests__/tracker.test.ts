import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import {
  detectTopologyChanges,
  recordAnomaly,
  resolveAnomaly,
  suppressAnomaly,
  isAnomalySuppressed,
} from '../tracker.js';

describe('topology tracker', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  afterEach(() => {
    db.close();
  });

  function insertDevice(mac: string, name: string, type: string, model: string, firmware: string): void {
    db.prepare(`
      INSERT INTO devices (mac, name, type, model, firmware, last_seen)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(mac, name, type, model, firmware, new Date().toISOString());
  }

  describe('detectTopologyChanges', () => {
    it('detects added devices', () => {
      // DB is empty, current has a device
      const current = [{ mac: 'aa:bb:cc:dd:ee:ff', name: 'AP-Living', type: 'uap', model: 'U6-Pro', firmware: '6.5.0' }];
      const changes = detectTopologyChanges(db, current);

      expect(changes.length).toBe(1);
      expect(changes[0].event_type).toBe('added');
      expect(changes[0].device_mac).toBe('aa:bb:cc:dd:ee:ff');
    });

    it('detects removed devices', () => {
      insertDevice('aa:bb:cc:dd:ee:ff', 'AP-Living', 'uap', 'U6-Pro', '6.5.0');
      // Current list is empty
      const changes = detectTopologyChanges(db, []);

      expect(changes.length).toBe(1);
      expect(changes[0].event_type).toBe('removed');
      expect(changes[0].device_mac).toBe('aa:bb:cc:dd:ee:ff');
    });

    it('detects changed fields', () => {
      insertDevice('aa:bb:cc:dd:ee:ff', 'AP-Living', 'uap', 'U6-Pro', '6.5.0');
      const current = [{ mac: 'aa:bb:cc:dd:ee:ff', name: 'AP-Living-Room', type: 'uap', model: 'U6-Pro', firmware: '6.6.0' }];

      const changes = detectTopologyChanges(db, current);
      // Should detect name change and firmware change
      expect(changes.length).toBe(2);

      const nameChange = changes.find(c => c.field === 'name');
      expect(nameChange).toBeDefined();
      expect(nameChange!.old_value).toBe('AP-Living');
      expect(nameChange!.new_value).toBe('AP-Living-Room');

      const fwChange = changes.find(c => c.field === 'firmware');
      expect(fwChange).toBeDefined();
      expect(fwChange!.old_value).toBe('6.5.0');
      expect(fwChange!.new_value).toBe('6.6.0');
    });

    it('only tracks name, type, model, firmware fields', () => {
      insertDevice('aa:bb:cc:dd:ee:ff', 'AP-Living', 'uap', 'U6-Pro', '6.5.0');
      // Same tracked fields, only untracked differences
      const current = [{ mac: 'aa:bb:cc:dd:ee:ff', name: 'AP-Living', type: 'uap', model: 'U6-Pro', firmware: '6.5.0' }];

      const changes = detectTopologyChanges(db, current);
      expect(changes.length).toBe(0);
    });

    it('handles mixed adds, removes, and changes', () => {
      insertDevice('aa:bb:cc:dd:ee:01', 'AP-1', 'uap', 'U6-Lite', '6.5.0');
      insertDevice('aa:bb:cc:dd:ee:02', 'AP-2', 'uap', 'U6-Pro', '6.5.0');

      const current = [
        { mac: 'aa:bb:cc:dd:ee:02', name: 'AP-2-Updated', type: 'uap', model: 'U6-Pro', firmware: '6.5.0' }, // changed
        { mac: 'aa:bb:cc:dd:ee:03', name: 'AP-3', type: 'uap', model: 'U6-LR', firmware: '6.5.0' }, // added
      ];
      // aa:bb:cc:dd:ee:01 is removed

      const changes = detectTopologyChanges(db, current);
      expect(changes.some(c => c.event_type === 'removed' && c.device_mac === 'aa:bb:cc:dd:ee:01')).toBe(true);
      expect(changes.some(c => c.event_type === 'added' && c.device_mac === 'aa:bb:cc:dd:ee:03')).toBe(true);
      expect(changes.some(c => c.event_type === 'changed' && c.device_mac === 'aa:bb:cc:dd:ee:02')).toBe(true);
    });

    it('returns empty array when no changes', () => {
      insertDevice('aa:bb:cc:dd:ee:ff', 'AP-1', 'uap', 'U6-Pro', '6.5.0');
      const current = [{ mac: 'aa:bb:cc:dd:ee:ff', name: 'AP-1', type: 'uap', model: 'U6-Pro', firmware: '6.5.0' }];

      const changes = detectTopologyChanges(db, current);
      expect(changes.length).toBe(0);
    });
  });
});

describe('anomaly lifecycle', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  afterEach(() => {
    db.close();
  });

  describe('recordAnomaly', () => {
    it('inserts anomaly and returns id', () => {
      const id = recordAnomaly(db, {
        device_mac: 'aa:bb:cc:dd:ee:ff',
        metric: 'cpu',
        expected_value: 50,
        actual_value: 90,
        deviation: 8.0,
      });

      expect(id).toBeGreaterThan(0);

      const row = db.prepare('SELECT * FROM anomalies WHERE id = ?').get(id) as Record<string, unknown>;
      expect(row.device_mac).toBe('aa:bb:cc:dd:ee:ff');
      expect(row.metric).toBe('cpu');
      expect(row.expected_value).toBe(50);
      expect(row.actual_value).toBe(90);
      expect(row.deviation).toBe(8.0);
      expect(row.detected_at).toBeTruthy();
      expect(row.resolved_at).toBeNull();
      expect(row.suppressed).toBe(0);
    });
  });

  describe('resolveAnomaly', () => {
    it('sets resolved_at timestamp', () => {
      const id = recordAnomaly(db, {
        device_mac: 'aa:bb:cc:dd:ee:ff',
        metric: 'cpu',
        expected_value: 50,
        actual_value: 90,
        deviation: 8.0,
      });

      resolveAnomaly(db, id);

      const row = db.prepare('SELECT resolved_at FROM anomalies WHERE id = ?').get(id) as { resolved_at: string | null };
      expect(row.resolved_at).not.toBeNull();
    });
  });

  describe('suppressAnomaly', () => {
    it('sets suppressed flag to 1', () => {
      const id = recordAnomaly(db, {
        device_mac: 'aa:bb:cc:dd:ee:ff',
        metric: 'cpu',
        expected_value: 50,
        actual_value: 90,
        deviation: 8.0,
      });

      suppressAnomaly(db, id);

      const row = db.prepare('SELECT suppressed FROM anomalies WHERE id = ?').get(id) as { suppressed: number };
      expect(row.suppressed).toBe(1);
    });
  });

  describe('isAnomalySuppressed', () => {
    it('returns false when no suppressed anomaly exists', () => {
      expect(isAnomalySuppressed(db, 'aa:bb:cc:dd:ee:ff', 'cpu')).toBe(false);
    });

    it('returns true when active suppressed anomaly exists', () => {
      const id = recordAnomaly(db, {
        device_mac: 'aa:bb:cc:dd:ee:ff',
        metric: 'cpu',
        expected_value: 50,
        actual_value: 90,
        deviation: 8.0,
      });

      suppressAnomaly(db, id);

      expect(isAnomalySuppressed(db, 'aa:bb:cc:dd:ee:ff', 'cpu')).toBe(true);
    });

    it('returns false when suppressed anomaly is resolved', () => {
      const id = recordAnomaly(db, {
        device_mac: 'aa:bb:cc:dd:ee:ff',
        metric: 'cpu',
        expected_value: 50,
        actual_value: 90,
        deviation: 8.0,
      });

      suppressAnomaly(db, id);
      resolveAnomaly(db, id);

      expect(isAnomalySuppressed(db, 'aa:bb:cc:dd:ee:ff', 'cpu')).toBe(false);
    });

    it('returns false for different device/metric', () => {
      const id = recordAnomaly(db, {
        device_mac: 'aa:bb:cc:dd:ee:ff',
        metric: 'cpu',
        expected_value: 50,
        actual_value: 90,
        deviation: 8.0,
      });

      suppressAnomaly(db, id);

      expect(isAnomalySuppressed(db, 'aa:bb:cc:dd:ee:ff', 'mem')).toBe(false);
      expect(isAnomalySuppressed(db, 'xx:xx:xx:xx:xx:xx', 'cpu')).toBe(false);
    });
  });
});
