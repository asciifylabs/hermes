/**
 * Terminal output formatters for the Sentinel CLI.
 * All formatters write to stdout via console.log and accept parsed API response objects.
 */

interface Device {
  mac: string;
  name: string | null;
  type: string | null;
  model: string | null;
  firmware: string | null;
  last_seen: string | null;
  site: string | null;
}

interface StatusResponse {
  devices: Device[];
  device_count: number;
  timestamp: string;
}

interface Recommendation {
  id: number;
  type: string;
  severity: string;
  confidence: number | null;
  title: string;
  detail: string | null;
  affected_devices: string[];
  action_items: string[];
  created_at: string;
  acted_on: boolean;
  resolved_at: string | null;
}

interface RecommendationResponse {
  recommendations: Recommendation[];
  count: number;
}

interface TelemetryDataPoint {
  device_mac: string;
  metric: string;
  value?: number;
  avg_value?: number;
  min_value?: number;
  max_value?: number;
  sample_count?: number;
  timestamp?: string;
  hour?: string;
  day?: string;
}

interface TelemetryResponse {
  data: TelemetryDataPoint[];
  count: number;
  resolution: string;
}

interface QueryResponse {
  answer: string;
  recommendations?: Recommendation[];
  token_usage?: { input_tokens: number; output_tokens: number };
}

/** Type label mapping for device types */
const TYPE_LABELS: Record<string, string> = {
  uap: 'Access Point',
  usw: 'Switch',
  ugw: 'Gateway',
  udm: 'Dream Machine',
  uxg: 'Gateway',
};

function padRight(str: string, len: number): string {
  return str.length >= len ? str.slice(0, len) : str + ' '.repeat(len - str.length);
}

function formatTable(headers: string[], rows: string[][], widths: number[]): void {
  const header = headers.map((h, i) => padRight(h, widths[i]!)).join('  ');
  const separator = widths.map((w) => '-'.repeat(w)).join('  ');
  console.log(header);
  console.log(separator);
  for (const row of rows) {
    console.log(row.map((cell, i) => padRight(cell, widths[i]!)).join('  '));
  }
}

/** Format and display device status table, grouped by type */
export function formatStatus(data: StatusResponse): void {
  console.log(`\nSentinel Network Status (${data.device_count} devices)`);
  console.log(`Timestamp: ${data.timestamp}\n`);

  if (data.devices.length === 0) {
    console.log('No devices found.');
    return;
  }

  // Group by type
  const groups = new Map<string, Device[]>();
  for (const device of data.devices) {
    const type = device.type ?? 'unknown';
    if (!groups.has(type)) groups.set(type, []);
    groups.get(type)!.push(device);
  }

  const headers = ['Name', 'Type', 'Model', 'Firmware', 'Last Seen'];
  const widths = [22, 14, 12, 10, 22];

  for (const [type, devices] of groups) {
    const label = TYPE_LABELS[type] ?? type;
    console.log(`--- ${label}s ---`);
    const rows = devices.map((d) => [
      d.name ?? d.mac,
      label,
      d.model ?? '-',
      d.firmware ?? '-',
      d.last_seen ?? '-',
    ]);
    formatTable(headers, rows, widths);
    console.log('');
  }
}

/** Format and display recommendations with severity prefix */
export function formatRecommendations(data: RecommendationResponse): void {
  if (data.recommendations.length === 0) {
    console.log('No active recommendations.');
    return;
  }

  console.log(`\n${data.count} Active Recommendation${data.count !== 1 ? 's' : ''}\n`);

  for (const rec of data.recommendations) {
    const severity = `[${rec.severity.toUpperCase()}]`;
    console.log(`${severity} ${rec.title}`);
    if (rec.detail) {
      const truncated = rec.detail.length > 80 ? rec.detail.slice(0, 77) + '...' : rec.detail;
      console.log(`  ${truncated}`);
    }
    if (rec.affected_devices.length > 0) {
      console.log(`  Affected: ${rec.affected_devices.join(', ')}`);
    }
    console.log(`  Created: ${rec.created_at}`);
    console.log('');
  }
}

/** Format and display telemetry data table */
export function formatTelemetry(data: TelemetryResponse): void {
  console.log(`\nTelemetry Data (${data.count} points, ${data.resolution} resolution)\n`);

  if (data.data.length === 0) {
    console.log('No telemetry data found.');
    return;
  }

  const headers = ['Device', 'Metric', 'Value', 'Time'];
  const widths = [20, 18, 12, 24];

  const rows = data.data.map((point) => {
    const value = point.value ?? point.avg_value ?? 0;
    const time = point.timestamp ?? point.hour ?? point.day ?? '-';
    return [point.device_mac, point.metric, String(value), time];
  });

  formatTable(headers, rows, widths);
}

/** Format and display query result with optional recommendations and token usage */
export function formatQueryResult(data: QueryResponse): void {
  console.log(`\n${data.answer}\n`);

  if (data.recommendations && data.recommendations.length > 0) {
    console.log('Related Recommendations:');
    formatRecommendations({ recommendations: data.recommendations, count: data.recommendations.length });
  }

  if (data.token_usage) {
    console.log(`  (tokens: ${data.token_usage.input_tokens} in, ${data.token_usage.output_tokens} out)`);
  }
}
