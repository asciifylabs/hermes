import { describe, it, expect } from 'vitest';
import { Registry } from 'prom-client';
import { createMetricsRegistry, type SentinelMetrics } from '../registry.js';

describe('createMetricsRegistry', () => {
  it('returns a custom Registry instance (not global)', () => {
    const { registry } = createMetricsRegistry();
    expect(registry).toBeInstanceOf(Registry);
  });

  it('returns a metrics object with all expected metric fields', () => {
    const { metrics } = createMetricsRegistry();

    // Device metrics
    expect(metrics.unifi_device_up).toBeDefined();
    expect(metrics.unifi_device_uptime_seconds).toBeDefined();
    expect(metrics.unifi_device_firmware_upgradable).toBeDefined();

    // Client metrics
    expect(metrics.unifi_clients_total).toBeDefined();

    // RF metrics
    expect(metrics.unifi_radio_channel_utilization_ratio).toBeDefined();
    expect(metrics.unifi_radio_satisfaction_ratio).toBeDefined();

    // Bandwidth metrics
    expect(metrics.unifi_device_tx_bytes_total).toBeDefined();
    expect(metrics.unifi_device_rx_bytes_total).toBeDefined();

    // Alert metrics
    expect(metrics.unifi_alerts_total).toBeDefined();

    // DPI metrics
    expect(metrics.unifi_dpi_rx_bytes).toBeDefined();
    expect(metrics.unifi_dpi_tx_bytes).toBeDefined();

    // Rogue metrics
    expect(metrics.unifi_rogue_aps_total).toBeDefined();

    // Network metrics
    expect(metrics.unifi_networks_total).toBeDefined();
    expect(metrics.unifi_network_vlan_configured).toBeDefined();

    // Health/subsystem metrics
    expect(metrics.unifi_subsystem_status).toBeDefined();
    expect(metrics.unifi_subsystem_clients).toBeDefined();
    expect(metrics.unifi_site_uptime_seconds).toBeDefined();
  });

  it('all expected metric names are registered in the registry', async () => {
    const { registry } = createMetricsRegistry();
    const output = await registry.metrics();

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

  it('device metrics have correct label names', async () => {
    const { registry } = createMetricsRegistry();
    const metric = await registry.getSingleMetric('unifi_device_up');
    // prom-client stores labelNames in the metric
    expect((metric as any).labelNames).toEqual(
      expect.arrayContaining(['device_name', 'device_mac', 'device_type', 'site'])
    );
  });

  it('radio metrics have correct label names including radio', async () => {
    const { registry } = createMetricsRegistry();
    const metric = await registry.getSingleMetric('unifi_radio_channel_utilization_ratio');
    expect((metric as any).labelNames).toEqual(
      expect.arrayContaining(['device_name', 'device_mac', 'device_type', 'site', 'radio'])
    );
  });

  it('client metrics have correct label names', async () => {
    const { registry } = createMetricsRegistry();
    const metric = await registry.getSingleMetric('unifi_clients_total');
    expect((metric as any).labelNames).toEqual(
      expect.arrayContaining(['site', 'device_name', 'device_mac'])
    );
  });

  it('alert metrics have correct label names', async () => {
    const { registry } = createMetricsRegistry();
    const metric = await registry.getSingleMetric('unifi_alerts_total');
    expect((metric as any).labelNames).toEqual(
      expect.arrayContaining(['site', 'category', 'severity'])
    );
  });

  it('subsystem metrics have correct label names', async () => {
    const { registry } = createMetricsRegistry();
    const metric = await registry.getSingleMetric('unifi_subsystem_status');
    expect((metric as any).labelNames).toEqual(
      expect.arrayContaining(['site', 'subsystem'])
    );
  });

  it('registry.metrics() returns string containing TYPE declarations', async () => {
    const { registry, metrics } = createMetricsRegistry();
    // Set a value so output is non-empty
    metrics.unifi_device_up.set({ device_name: 'test', device_mac: 'aa:bb:cc', device_type: 'uap', site: 'default' }, 1);
    const output = await registry.metrics();
    expect(output).toContain('# TYPE');
    expect(output).toContain('# HELP');
  });

  it('setting a metric value appears in registry output', async () => {
    const { registry, metrics } = createMetricsRegistry();
    metrics.unifi_device_up.set(
      { device_name: 'ap-office', device_mac: '00:11:22:33:44:55', device_type: 'uap', site: 'default' },
      1
    );
    const output = await registry.metrics();
    expect(output).toContain('unifi_device_up');
    expect(output).toContain('ap-office');
    expect(output).toContain('1');
  });
});
