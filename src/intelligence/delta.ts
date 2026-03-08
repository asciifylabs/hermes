import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';

/** Snapshot of network state for delta computation between analysis runs */
export interface AnalysisSnapshot {
  timestamp: string;
  deviceCount: number;
  clientCount: number;
  alarmHashes: string[];
  metricDigest: Record<string, number>;
}

/**
 * Capture a snapshot of the current network state from the database.
 * Used to compute deltas between analysis runs.
 */
export function captureSnapshot(db: Database.Database): AnalysisSnapshot {
  const timestamp = new Date().toISOString();

  // Count devices
  const deviceRow = db.prepare('SELECT COUNT(*) as count FROM devices').get() as {
    count: number;
  };
  const deviceCount = deviceRow.count;

  // Count distinct client MACs from recent client_signal telemetry (last hour)
  const clientRow = db
    .prepare(
      `SELECT COUNT(DISTINCT device_mac) as count FROM telemetry_raw
     WHERE metric = 'client_signal'
       AND timestamp > datetime('now', '-1 hour')`,
    )
    .get() as { count: number };
  const clientCount = clientRow.count;

  // Get recent alarm hashes (alarm entries from last hour)
  const alarmRows = db
    .prepare(
      `SELECT DISTINCT metric || ':' || device_mac as alarm_key
     FROM telemetry_raw
     WHERE metric LIKE 'alarm_%'
       AND timestamp > datetime('now', '-1 hour')`,
    )
    .all() as Array<{ alarm_key: string }>;
  const alarmHashes = alarmRows.map((r) => r.alarm_key);

  // Compute metric digest: average of key aggregate metrics from last hour
  const metricRows = db
    .prepare(
      `SELECT metric, AVG(value) as avg_val
     FROM telemetry_raw
     WHERE timestamp > datetime('now', '-1 hour')
       AND metric NOT LIKE 'alarm_%'
       AND metric NOT LIKE 'network_%'
     GROUP BY metric`,
    )
    .all() as Array<{ metric: string; avg_val: number }>;

  const metricDigest: Record<string, number> = {};
  for (const row of metricRows) {
    metricDigest[row.metric] = Math.round(row.avg_val * 100) / 100;
  }

  return { timestamp, deviceCount, clientCount, alarmHashes, metricDigest };
}

/**
 * Compute a human-readable delta between two analysis snapshots.
 * Returns a description of what changed since the last analysis.
 *
 * @param previous - Previous snapshot (null for initial analysis)
 * @param current - Current snapshot
 */
export function computeDelta(
  previous: AnalysisSnapshot | null,
  current: AnalysisSnapshot,
): string {
  if (previous === null) {
    return `Initial analysis - full snapshot: ${current.deviceCount} devices, ${current.clientCount} clients, ${current.alarmHashes.length} active alarms.`;
  }

  const changes: string[] = [];

  // Device count changes
  if (current.deviceCount !== previous.deviceCount) {
    changes.push(
      `Device count changed from ${previous.deviceCount} to ${current.deviceCount}`,
    );
  }

  // Client count changes
  if (current.clientCount !== previous.clientCount) {
    changes.push(
      `Client count changed from ${previous.clientCount} to ${current.clientCount}`,
    );
  }

  // New alarms
  const prevAlarmSet = new Set(previous.alarmHashes);
  const newAlarms = current.alarmHashes.filter((h) => !prevAlarmSet.has(h));
  if (newAlarms.length > 0) {
    changes.push(`${newAlarms.length} new alarm(s) detected: ${newAlarms.join(', ')}`);
  }

  // Metric shifts > 20%
  for (const [metric, currentValue] of Object.entries(current.metricDigest)) {
    const previousValue = previous.metricDigest[metric];
    if (previousValue !== undefined && previousValue !== 0) {
      const percentChange =
        Math.abs(currentValue - previousValue) / Math.abs(previousValue);
      if (percentChange > 0.2) {
        changes.push(
          `${metric} shifted ${percentChange > 0 ? (currentValue > previousValue ? 'up' : 'down') : ''} from ${previousValue} to ${currentValue} (${Math.round(percentChange * 100)}% change)`,
        );
      }
    }
  }

  if (changes.length === 0) {
    return 'No significant changes since last analysis.';
  }

  return `Changes since last analysis:\n- ${changes.join('\n- ')}`;
}

/**
 * Compute a SHA256 hash for recommendation deduplication.
 * Sorts affected devices to ensure consistent hashing regardless of order.
 */
export function hashRecommendation(
  type: string,
  affectedDevices: string[],
  title: string,
): string {
  const sorted = [...affectedDevices].sort();
  const input = type + sorted.join(',') + title;
  return createHash('sha256').update(input).digest('hex');
}
