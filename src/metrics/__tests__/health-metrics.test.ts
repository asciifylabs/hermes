import { describe, it, expect } from 'vitest';
import { createMetricsRegistry } from '../registry.js';

describe('health metrics', () => {
  it('registry.metrics() output contains process_cpu_seconds_total from collectDefaultMetrics', async () => {
    const { registry } = createMetricsRegistry();
    const output = await registry.metrics();
    expect(output).toContain('process_cpu_seconds_total');
  });

  it('registry.metrics() output contains process_resident_memory_bytes from collectDefaultMetrics', async () => {
    const { registry } = createMetricsRegistry();
    const output = await registry.metrics();
    expect(output).toContain('process_resident_memory_bytes');
  });

  it('sentinel_api_errors_total counter exists and can be incremented with site+error_type labels', async () => {
    const { registry, health } = createMetricsRegistry();
    health.sentinel_api_errors_total.inc({ site: 'default', error_type: 'timeout' });
    const output = await registry.metrics();
    expect(output).toContain('sentinel_api_errors_total');
    expect(output).toContain('timeout');
  });

  it('sentinel_claude_tokens_total counter exists and can be incremented with type label', async () => {
    const { registry, health } = createMetricsRegistry();
    health.sentinel_claude_tokens_total.inc({ type: 'input' }, 100);
    health.sentinel_claude_tokens_total.inc({ type: 'output' }, 50);
    health.sentinel_claude_tokens_total.inc({ type: 'cache_read' }, 200);
    health.sentinel_claude_tokens_total.inc({ type: 'cache_creation' }, 0);
    const output = await registry.metrics();
    expect(output).toContain('sentinel_claude_tokens_total');
    expect(output).toContain('input');
  });

  it('sentinel_claude_requests_total counter exists and can be incremented with status label', async () => {
    const { registry, health } = createMetricsRegistry();
    health.sentinel_claude_requests_total.inc({ status: 'success' });
    health.sentinel_claude_requests_total.inc({ status: 'error' });
    const output = await registry.metrics();
    expect(output).toContain('sentinel_claude_requests_total');
    expect(output).toContain('success');
  });

  it('sentinel_collector_duration_seconds gauge exists with collector+site labels', async () => {
    const { registry, health } = createMetricsRegistry();
    health.sentinel_collector_duration_seconds.set({ collector: 'device', site: 'default' }, 1.5);
    const output = await registry.metrics();
    expect(output).toContain('sentinel_collector_duration_seconds');
    expect(output).toContain('device');
  });

  it('sentinel_up gauge exists and defaults to 1', async () => {
    const { registry } = createMetricsRegistry();
    const output = await registry.metrics();
    expect(output).toContain('sentinel_up');
    expect(output).toMatch(/sentinel_up 1/);
  });

  it('sentinel_analysis_queue_size gauge exists', async () => {
    const { registry, health } = createMetricsRegistry();
    health.sentinel_analysis_queue_size.set(3);
    const output = await registry.metrics();
    expect(output).toContain('sentinel_analysis_queue_size');
  });

  it('all existing unifi_* metrics still present (no regressions)', async () => {
    const { registry } = createMetricsRegistry();

    const expectedNames = [
      'unifi_device_up',
      'unifi_device_uptime_seconds',
      'unifi_device_firmware_upgradable',
      'unifi_clients_total',
      'unifi_radio_channel_utilization_ratio',
      'unifi_radio_satisfaction_ratio',
      'unifi_device_tx_bytes_total',
      'unifi_device_rx_bytes_total',
      'unifi_alerts_total',
      'unifi_dpi_rx_bytes',
      'unifi_dpi_tx_bytes',
      'unifi_rogue_aps_total',
      'unifi_networks_total',
      'unifi_network_vlan_configured',
      'unifi_subsystem_status',
      'unifi_subsystem_clients',
      'unifi_site_uptime_seconds',
    ];

    for (const name of expectedNames) {
      const metric = await registry.getSingleMetric(name);
      expect(metric, `metric "${name}" should be registered`).toBeDefined();
    }
  });
});
