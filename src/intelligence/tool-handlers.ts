import type Database from 'better-sqlite3';
import type {
  ToolHandlers,
  DeviceInfo,
  RfMetricRow,
  SecurityDataResult,
  CapacityDataResult,
  BaselineRow,
  AnomalyRow,
  TopologyChange,
  QueryDevicesInput,
  QueryRfMetricsInput,
  QuerySecurityDataInput,
  QueryCapacityDataInput,
  QueryBaselinesInput,
  QueryAnomaliesInput,
  QueryTopologyChangesInput,
} from './types.js';

const RF_METRICS = [
  'channel_utilization',
  'satisfaction',
  'tx_retries',
  'rx_retries',
  'noise_floor',
  'tx_power',
];

/**
 * Factory function that creates all tool handler query functions.
 * Each handler executes synchronous better-sqlite3 queries and returns plain objects.
 */
export function createToolHandlers(db: Database.Database): ToolHandlers {

  function queryDevices(input: QueryDevicesInput): DeviceInfo[] {
    const limit = input.limit ?? 50;
    let sql = 'SELECT mac, name, type, model, firmware, last_seen FROM devices';
    const params: unknown[] = [];

    if (input.type) {
      sql += ' WHERE type = ?';
      params.push(input.type);
    }
    sql += ' ORDER BY last_seen DESC LIMIT ?';
    params.push(limit);

    return db.prepare(sql).all(...params) as DeviceInfo[];
  }

  function queryRfMetrics(input: QueryRfMetricsInput): RfMetricRow[] {
    const hoursBack = input.hours_back ?? 1;
    const includeBaselines = input.include_baselines ?? false;
    const placeholders = RF_METRICS.map(() => '?').join(', ');

    if (includeBaselines) {
      // Compute current hour_of_week for baseline join
      const now = new Date();
      const hourOfWeek = now.getUTCDay() * 24 + now.getUTCHours();

      let sql = `
        SELECT
          t.device_mac,
          d.name AS device_name,
          t.metric,
          t.value,
          t.timestamp,
          b.avg_value AS baseline_avg,
          b.stddev AS baseline_stddev
        FROM telemetry_raw t
        LEFT JOIN devices d ON t.device_mac = d.mac
        LEFT JOIN baselines b ON t.device_mac = b.device_mac
          AND t.metric = b.metric
          AND b.hour_of_week = ?
        WHERE t.metric IN (${placeholders})
          AND t.timestamp > datetime('now', '-' || ? || ' hours')
      `;
      const params: unknown[] = [hourOfWeek, ...RF_METRICS, hoursBack];

      if (input.device_mac) {
        sql += ' AND t.device_mac = ?';
        params.push(input.device_mac);
      }
      sql += ' ORDER BY t.timestamp DESC';

      return db.prepare(sql).all(...params) as RfMetricRow[];
    }

    // Without baselines
    let sql = `
      SELECT
        t.device_mac,
        d.name AS device_name,
        t.metric,
        t.value,
        t.timestamp,
        NULL AS baseline_avg,
        NULL AS baseline_stddev
      FROM telemetry_raw t
      LEFT JOIN devices d ON t.device_mac = d.mac
      WHERE t.metric IN (${placeholders})
        AND t.timestamp > datetime('now', '-' || ? || ' hours')
    `;
    const params: unknown[] = [...RF_METRICS, hoursBack];

    if (input.device_mac) {
      sql += ' AND t.device_mac = ?';
      params.push(input.device_mac);
    }
    sql += ' ORDER BY t.timestamp DESC';

    return db.prepare(sql).all(...params) as RfMetricRow[];
  }

  function querySecurityData(input: QuerySecurityDataInput): SecurityDataResult {
    const hoursBack = input.hours_back ?? 24;

    // Unknown clients: MACs in telemetry_raw with client_signal that aren't in devices table
    const unknown_clients = db.prepare(`
      SELECT DISTINCT
        t.device_mac AS mac,
        NULL AS hostname,
        MAX(t.timestamp) AS last_seen,
        '' AS ap_mac
      FROM telemetry_raw t
      WHERE t.metric = 'client_signal'
        AND t.timestamp > datetime('now', '-' || ? || ' hours')
        AND t.device_mac NOT IN (SELECT mac FROM devices)
      GROUP BY t.device_mac
    `).all(hoursBack) as SecurityDataResult['unknown_clients'];

    // Alarm patterns: group by alarm metric prefix (alarm_X -> category = X)
    const alarm_patterns = db.prepare(`
      SELECT
        REPLACE(metric, 'alarm_', '') AS category,
        'warning' AS severity,
        COUNT(*) AS count
      FROM telemetry_raw
      WHERE metric LIKE 'alarm_%'
        AND timestamp > datetime('now', '-' || ? || ' hours')
      GROUP BY metric
    `).all(hoursBack) as SecurityDataResult['alarm_patterns'];

    // Network config: distinct network entries
    const network_config = db.prepare(`
      SELECT DISTINCT
        REPLACE(metric, 'network_', '') AS name,
        CAST(value AS TEXT) AS vlan_id,
        NULL AS purpose
      FROM telemetry_raw
      WHERE metric LIKE 'network_%'
        AND timestamp > datetime('now', '-' || ? || ' hours')
    `).all(hoursBack) as SecurityDataResult['network_config'];

    return { unknown_clients, alarm_patterns, network_config };
  }

  function queryCapacityData(input: QueryCapacityDataInput): CapacityDataResult {
    const hoursBack = input.hours_back ?? 24;

    // AP client counts from telemetry_hourly
    const ap_client_counts = db.prepare(`
      SELECT
        h.device_mac,
        d.name,
        CAST(h.avg_value AS INTEGER) AS client_count
      FROM telemetry_hourly h
      LEFT JOIN devices d ON h.device_mac = d.mac
      WHERE h.metric = 'client_count'
        AND h.hour > datetime('now', '-' || ? || ' hours')
      ORDER BY h.avg_value DESC
    `).all(hoursBack) as CapacityDataResult['ap_client_counts'];

    // Bandwidth trends from telemetry_hourly
    const bandwidth_trends = db.prepare(`
      SELECT
        device_mac,
        metric,
        AVG(avg_value) AS avg_value,
        MAX(max_value) AS max_value
      FROM telemetry_hourly
      WHERE metric LIKE '%bytes%'
        AND hour > datetime('now', '-' || ? || ' hours')
      GROUP BY device_mac, metric
    `).all(hoursBack) as CapacityDataResult['bandwidth_trends'];

    return { ap_client_counts, bandwidth_trends };
  }

  function queryBaselines(input: QueryBaselinesInput): BaselineRow[] {
    let sql = 'SELECT device_mac, metric, hour_of_week, avg_value, stddev, sample_count, updated_at FROM baselines WHERE 1=1';
    const params: unknown[] = [];

    if (input.device_mac) {
      sql += ' AND device_mac = ?';
      params.push(input.device_mac);
    }
    if (input.metric) {
      sql += ' AND metric = ?';
      params.push(input.metric);
    }
    if (input.hour_of_week !== undefined) {
      sql += ' AND hour_of_week = ?';
      params.push(input.hour_of_week);
    }

    sql += ' ORDER BY device_mac, metric, hour_of_week';
    return db.prepare(sql).all(...params) as BaselineRow[];
  }

  function queryAnomalies(input: QueryAnomaliesInput): AnomalyRow[] {
    const hoursBack = input.hours_back ?? 24;
    const includeSuppressed = input.include_suppressed ?? false;

    let sql = `
      SELECT id, device_mac, metric, expected_value, actual_value, deviation, detected_at, resolved_at, suppressed
      FROM anomalies
      WHERE detected_at > datetime('now', '-' || ? || ' hours')
    `;
    const params: unknown[] = [hoursBack];

    if (!includeSuppressed) {
      sql += ' AND suppressed = 0';
    }

    sql += ' ORDER BY detected_at DESC';
    return db.prepare(sql).all(...params) as AnomalyRow[];
  }

  function queryTopologyChanges(input: QueryTopologyChangesInput): TopologyChange[] {
    const hoursBack = input.hours_back ?? 24;

    // Classify devices based on last_seen recency
    const rows = db.prepare(`
      SELECT
        mac AS device_mac,
        name,
        type,
        last_seen,
        CASE
          WHEN last_seen > datetime('now', '-' || ? || ' hours') THEN 'recent'
          WHEN last_seen IS NULL THEN 'new'
          ELSE 'stale'
        END AS status
      FROM devices
      ORDER BY last_seen DESC
    `).all(hoursBack) as TopologyChange[];

    return rows;
  }

  return {
    queryDevices,
    queryRfMetrics,
    querySecurityData,
    queryCapacityData,
    queryBaselines,
    queryAnomalies,
    queryTopologyChanges,
  };
}
