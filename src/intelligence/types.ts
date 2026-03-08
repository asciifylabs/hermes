import type Database from 'better-sqlite3';

/** Analysis domain types */
export type AnalysisType = 'rf' | 'security' | 'anomaly' | 'capacity' | 'comprehensive';

/** Severity levels for recommendations */
export type Severity = 'critical' | 'warning' | 'info';

/** A single recommendation produced by the intelligence agent */
export interface Recommendation {
  type: AnalysisType;
  severity: Severity;
  confidence: number; // 0-1
  title: string;
  detail: string;
  affected_devices: string[];
  action_items: string[];
  hash: string;
}

/** Result of a single analysis run */
export interface AnalysisResult {
  recommendations: Recommendation[];
  token_usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_tokens: number;
    cache_creation_tokens: number;
  };
  model: string;
  turns: number;
  timestamp: string;
}

/** Device inventory row */
export interface DeviceInfo {
  mac: string;
  name: string | null;
  type: string | null;
  model: string | null;
  firmware: string | null;
  last_seen: string | null;
}

/** RF metric row with optional baseline comparison */
export interface RfMetricRow {
  device_mac: string;
  device_name: string | null;
  metric: string;
  value: number;
  timestamp: string;
  baseline_avg: number | null;
  baseline_stddev: number | null;
}

/** Security analysis result */
export interface SecurityDataResult {
  unknown_clients: Array<{
    mac: string;
    hostname: string | null;
    last_seen: string;
    ap_mac: string;
  }>;
  alarm_patterns: Array<{
    category: string;
    severity: string;
    count: number;
  }>;
  network_config: Array<{
    name: string;
    vlan_id: string | null;
    purpose: string | null;
  }>;
}

/** Capacity analysis result */
export interface CapacityDataResult {
  ap_client_counts: Array<{
    device_mac: string;
    name: string | null;
    client_count: number;
  }>;
  bandwidth_trends: Array<{
    device_mac: string;
    metric: string;
    avg_value: number;
    max_value: number;
  }>;
}

/** Baseline row from baselines table */
export interface BaselineRow {
  device_mac: string;
  metric: string;
  hour_of_week: number;
  avg_value: number;
  stddev: number;
  sample_count: number;
  updated_at: string | null;
}

/** Anomaly row from anomalies table */
export interface AnomalyRow {
  id: number;
  device_mac: string;
  metric: string;
  expected_value: number | null;
  actual_value: number | null;
  deviation: number | null;
  detected_at: string;
  resolved_at: string | null;
  suppressed: number;
}

/** Topology change event */
export interface TopologyChange {
  device_mac: string;
  name: string | null;
  type: string | null;
  last_seen: string | null;
  status: 'recent' | 'stale' | 'new';
}

/** Input types for each tool handler */
export interface QueryDevicesInput {
  type?: string;
  limit?: number;
}

export interface QueryRfMetricsInput {
  device_mac?: string;
  hours_back?: number;
  include_baselines?: boolean;
}

export interface QuerySecurityDataInput {
  hours_back?: number;
}

export interface QueryCapacityDataInput {
  hours_back?: number;
}

export interface QueryBaselinesInput {
  device_mac?: string;
  metric?: string;
  hour_of_week?: number;
}

export interface QueryAnomaliesInput {
  hours_back?: number;
  include_suppressed?: boolean;
}

export interface QueryTopologyChangesInput {
  hours_back?: number;
}

/** Tool handler function signatures */
export interface ToolHandlers {
  queryDevices: (input: QueryDevicesInput) => DeviceInfo[];
  queryRfMetrics: (input: QueryRfMetricsInput) => RfMetricRow[];
  querySecurityData: (input: QuerySecurityDataInput) => SecurityDataResult;
  queryCapacityData: (input: QueryCapacityDataInput) => CapacityDataResult;
  queryBaselines: (input: QueryBaselinesInput) => BaselineRow[];
  queryAnomalies: (input: QueryAnomaliesInput) => AnomalyRow[];
  queryTopologyChanges: (input: QueryTopologyChangesInput) => TopologyChange[];
}
