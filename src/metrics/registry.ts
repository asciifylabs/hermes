import { Registry, Gauge, Counter, collectDefaultMetrics } from 'prom-client';

const DEVICE_LABELS = ['device_name', 'device_mac', 'device_type', 'site'] as const;
const RADIO_LABELS = ['device_name', 'device_mac', 'device_type', 'site', 'radio'] as const;
const CLIENT_LABELS = ['site', 'device_name', 'device_mac'] as const;
const ALERT_LABELS = ['site', 'category', 'severity'] as const;
const SUBSYSTEM_LABELS = ['site', 'subsystem'] as const;
const SITE_LABELS = ['site'] as const;
const DPI_LABELS = ['site', 'category'] as const;
const NETWORK_VLAN_LABELS = ['site', 'network_name', 'vlan_id'] as const;

export interface SentinelMetrics {
  // Device metrics
  unifi_device_up: Gauge;
  unifi_device_uptime_seconds: Gauge;
  unifi_device_firmware_upgradable: Gauge;

  // Client metrics
  unifi_clients_total: Gauge;

  // RF metrics
  unifi_radio_channel_utilization_ratio: Gauge;
  unifi_radio_satisfaction_ratio: Gauge;

  // Bandwidth metrics
  unifi_device_tx_bytes_total: Gauge;
  unifi_device_rx_bytes_total: Gauge;

  // Alert metrics
  unifi_alerts_total: Gauge;

  // DPI metrics
  unifi_dpi_rx_bytes: Gauge;
  unifi_dpi_tx_bytes: Gauge;

  // Rogue metrics
  unifi_rogue_aps_total: Gauge;

  // Network metrics
  unifi_networks_total: Gauge;
  unifi_network_vlan_configured: Gauge;

  // Health/subsystem metrics
  unifi_subsystem_status: Gauge;
  unifi_subsystem_clients: Gauge;
  unifi_site_uptime_seconds: Gauge;
}

export interface SentinelHealthMetrics {
  sentinel_api_errors_total: Counter;
  sentinel_claude_tokens_total: Counter;
  sentinel_claude_requests_total: Counter;
  sentinel_collector_duration_seconds: Gauge;
  sentinel_up: Gauge;
  sentinel_analysis_queue_size: Gauge;
}

export function createMetricsRegistry(): { registry: Registry; metrics: SentinelMetrics; health: SentinelHealthMetrics } {
  const registry = new Registry();

  // Collect Node.js process metrics (CPU, memory, event loop, etc.)
  collectDefaultMetrics({ register: registry });

  const metrics: SentinelMetrics = {
    // Device metrics
    unifi_device_up: new Gauge({
      name: 'unifi_device_up',
      help: 'Whether the device is online (1) or offline (0)',
      labelNames: [...DEVICE_LABELS],
      registers: [registry],
    }),
    unifi_device_uptime_seconds: new Gauge({
      name: 'unifi_device_uptime_seconds',
      help: 'Device uptime in seconds',
      labelNames: [...DEVICE_LABELS],
      registers: [registry],
    }),
    unifi_device_firmware_upgradable: new Gauge({
      name: 'unifi_device_firmware_upgradable',
      help: 'Whether a firmware upgrade is available (1) or not (0)',
      labelNames: [...DEVICE_LABELS],
      registers: [registry],
    }),

    // Client metrics
    unifi_clients_total: new Gauge({
      name: 'unifi_clients_total',
      help: 'Total number of connected clients',
      labelNames: [...CLIENT_LABELS],
      registers: [registry],
    }),

    // RF metrics
    unifi_radio_channel_utilization_ratio: new Gauge({
      name: 'unifi_radio_channel_utilization_ratio',
      help: 'Radio channel utilization as a ratio (0-1)',
      labelNames: [...RADIO_LABELS],
      registers: [registry],
    }),
    unifi_radio_satisfaction_ratio: new Gauge({
      name: 'unifi_radio_satisfaction_ratio',
      help: 'Radio client satisfaction as a ratio (0-1)',
      labelNames: [...RADIO_LABELS],
      registers: [registry],
    }),

    // Bandwidth metrics
    unifi_device_tx_bytes_total: new Gauge({
      name: 'unifi_device_tx_bytes_total',
      help: 'Total transmitted bytes for device',
      labelNames: [...DEVICE_LABELS],
      registers: [registry],
    }),
    unifi_device_rx_bytes_total: new Gauge({
      name: 'unifi_device_rx_bytes_total',
      help: 'Total received bytes for device',
      labelNames: [...DEVICE_LABELS],
      registers: [registry],
    }),

    // Alert metrics
    unifi_alerts_total: new Gauge({
      name: 'unifi_alerts_total',
      help: 'Total number of alerts by category and severity',
      labelNames: [...ALERT_LABELS],
      registers: [registry],
    }),

    // DPI metrics
    unifi_dpi_rx_bytes: new Gauge({
      name: 'unifi_dpi_rx_bytes',
      help: 'DPI received bytes by category',
      labelNames: [...DPI_LABELS],
      registers: [registry],
    }),
    unifi_dpi_tx_bytes: new Gauge({
      name: 'unifi_dpi_tx_bytes',
      help: 'DPI transmitted bytes by category',
      labelNames: [...DPI_LABELS],
      registers: [registry],
    }),

    // Rogue metrics
    unifi_rogue_aps_total: new Gauge({
      name: 'unifi_rogue_aps_total',
      help: 'Total number of detected rogue access points',
      labelNames: [...SITE_LABELS],
      registers: [registry],
    }),

    // Network metrics
    unifi_networks_total: new Gauge({
      name: 'unifi_networks_total',
      help: 'Total number of configured networks',
      labelNames: [...SITE_LABELS],
      registers: [registry],
    }),
    unifi_network_vlan_configured: new Gauge({
      name: 'unifi_network_vlan_configured',
      help: 'Whether a network VLAN is configured (1) or not (0)',
      labelNames: [...NETWORK_VLAN_LABELS],
      registers: [registry],
    }),

    // Health/subsystem metrics
    unifi_subsystem_status: new Gauge({
      name: 'unifi_subsystem_status',
      help: 'Subsystem health status (1=ok, 0=not ok)',
      labelNames: [...SUBSYSTEM_LABELS],
      registers: [registry],
    }),
    unifi_subsystem_clients: new Gauge({
      name: 'unifi_subsystem_clients',
      help: 'Number of clients per subsystem',
      labelNames: [...SUBSYSTEM_LABELS],
      registers: [registry],
    }),
    unifi_site_uptime_seconds: new Gauge({
      name: 'unifi_site_uptime_seconds',
      help: 'Site uptime in seconds',
      labelNames: [...SITE_LABELS],
      registers: [registry],
    }),
  };

  // Sentinel health metrics
  const health: SentinelHealthMetrics = {
    sentinel_api_errors_total: new Counter({
      name: 'sentinel_api_errors_total',
      help: 'Total API errors by site and error type',
      labelNames: ['site', 'error_type'],
      registers: [registry],
    }),
    sentinel_claude_tokens_total: new Counter({
      name: 'sentinel_claude_tokens_total',
      help: 'Total Claude API tokens consumed by type',
      labelNames: ['type'],
      registers: [registry],
    }),
    sentinel_claude_requests_total: new Counter({
      name: 'sentinel_claude_requests_total',
      help: 'Total Claude API requests by status',
      labelNames: ['status'],
      registers: [registry],
    }),
    sentinel_collector_duration_seconds: new Gauge({
      name: 'sentinel_collector_duration_seconds',
      help: 'Duration of collector execution in seconds',
      labelNames: ['collector', 'site'],
      registers: [registry],
    }),
    sentinel_up: new Gauge({
      name: 'sentinel_up',
      help: 'Whether Sentinel is up and running (1=up)',
      registers: [registry],
    }),
    sentinel_analysis_queue_size: new Gauge({
      name: 'sentinel_analysis_queue_size',
      help: 'Current size of the analysis queue',
      registers: [registry],
    }),
  };

  // Set sentinel_up to 1 immediately
  health.sentinel_up.set(1);

  return { registry, metrics, health };
}
