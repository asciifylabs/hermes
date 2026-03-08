import type Database from 'better-sqlite3';

/**
 * Represents a detected topology change.
 */
export interface TopologyChange {
  event_type: 'added' | 'removed' | 'changed';
  device_mac: string;
  field?: string;
  old_value?: string;
  new_value?: string;
  detected_at: string;
}

/**
 * Device snapshot used for topology comparison.
 */
export interface DeviceSnapshot {
  mac: string;
  name: string;
  type: string;
  model: string;
  firmware: string;
}

/** Fields tracked for topology change detection. */
const TRACKED_FIELDS: (keyof Omit<DeviceSnapshot, 'mac'>)[] = ['name', 'type', 'model', 'firmware'];

/**
 * Detect topology changes by comparing a list of current devices
 * against the devices table in the database.
 *
 * Detects: added (in current, not in DB), removed (in DB, not in current),
 * changed (field differences for name/type/model/firmware).
 */
export function detectTopologyChanges(
  db: Database.Database,
  currentDevices: DeviceSnapshot[],
): TopologyChange[] {
  const now = new Date().toISOString();
  const changes: TopologyChange[] = [];

  // Get all devices from DB
  const dbDevices = db.prepare(
    'SELECT mac, name, type, model, firmware FROM devices'
  ).all() as DeviceSnapshot[];

  const dbMap = new Map(dbDevices.map(d => [d.mac, d]));
  const currentMap = new Map(currentDevices.map(d => [d.mac, d]));

  // Detect added devices
  for (const device of currentDevices) {
    if (!dbMap.has(device.mac)) {
      changes.push({
        event_type: 'added',
        device_mac: device.mac,
        detected_at: now,
      });
    }
  }

  // Detect removed devices
  for (const device of dbDevices) {
    if (!currentMap.has(device.mac)) {
      changes.push({
        event_type: 'removed',
        device_mac: device.mac,
        detected_at: now,
      });
    }
  }

  // Detect changed devices
  for (const current of currentDevices) {
    const existing = dbMap.get(current.mac);
    if (!existing) continue;

    for (const field of TRACKED_FIELDS) {
      const oldVal = existing[field] ?? '';
      const newVal = current[field] ?? '';
      if (oldVal !== newVal) {
        changes.push({
          event_type: 'changed',
          device_mac: current.mac,
          field,
          old_value: String(oldVal),
          new_value: String(newVal),
          detected_at: now,
        });
      }
    }
  }

  return changes;
}

/**
 * Record a new anomaly in the database.
 * @returns The inserted anomaly ID.
 */
export function recordAnomaly(
  db: Database.Database,
  anomaly: {
    device_mac: string;
    metric: string;
    expected_value: number;
    actual_value: number;
    deviation: number;
  },
): number {
  const result = db.prepare(`
    INSERT INTO anomalies (device_mac, metric, expected_value, actual_value, deviation, detected_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    anomaly.device_mac,
    anomaly.metric,
    anomaly.expected_value,
    anomaly.actual_value,
    anomaly.deviation,
    new Date().toISOString(),
  );

  return Number(result.lastInsertRowid);
}

/**
 * Mark an anomaly as resolved by setting resolved_at timestamp.
 */
export function resolveAnomaly(db: Database.Database, id: number): void {
  db.prepare(`
    UPDATE anomalies SET resolved_at = ? WHERE id = ?
  `).run(new Date().toISOString(), id);
}

/**
 * Suppress an anomaly (mark as known/accepted).
 */
export function suppressAnomaly(db: Database.Database, id: number): void {
  db.prepare(`
    UPDATE anomalies SET suppressed = 1 WHERE id = ?
  `).run(id);
}

/**
 * Check if there is an active (not resolved) suppressed anomaly
 * for the given device and metric.
 */
export function isAnomalySuppressed(
  db: Database.Database,
  device_mac: string,
  metric: string,
): boolean {
  const row = db.prepare(`
    SELECT COUNT(*) as cnt
    FROM anomalies
    WHERE device_mac = ? AND metric = ? AND suppressed = 1 AND resolved_at IS NULL
  `).get(device_mac, metric) as { cnt: number };

  return row.cnt > 0;
}
