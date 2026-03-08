import { describe, it, expect, vi } from 'vitest';
import { createMetricsRegistry } from '../registry.js';
import { createMetricsUpdater } from '../updater.js';
import type { MetricUpdate } from '../../collectors/types.js';

describe('createMetricsUpdater', () => {
  it('update() sets gauge values correctly', async () => {
    const { registry, metrics } = createMetricsRegistry();
    const updater = createMetricsUpdater(metrics);

    const updates: MetricUpdate[] = [
      {
        name: 'unifi_device_up',
        labels: { device_name: 'ap-lobby', device_mac: 'aa:bb:cc:dd:ee:ff', device_type: 'uap', site: 'default' },
        value: 1,
      },
      {
        name: 'unifi_device_uptime_seconds',
        labels: { device_name: 'ap-lobby', device_mac: 'aa:bb:cc:dd:ee:ff', device_type: 'uap', site: 'default' },
        value: 86400,
      },
    ];

    updater.update(updates);

    const output = await registry.metrics();
    expect(output).toContain('unifi_device_up');
    expect(output).toContain('ap-lobby');
    expect(output).toContain('86400');
  });

  it('unknown metric names are logged as warning, not thrown', () => {
    const { metrics } = createMetricsRegistry();
    const warnSpy = vi.fn();
    const logger = { warn: warnSpy } as any;
    const updater = createMetricsUpdater(metrics, logger);

    const updates: MetricUpdate[] = [
      { name: 'totally_unknown_metric', labels: { site: 'default' }, value: 42 },
    ];

    // Should not throw
    expect(() => updater.update(updates)).not.toThrow();
    expect(warnSpy).toHaveBeenCalledOnce();
  });

  it('warns only once per unknown metric name', () => {
    const { metrics } = createMetricsRegistry();
    const warnSpy = vi.fn();
    const logger = { warn: warnSpy } as any;
    const updater = createMetricsUpdater(metrics, logger);

    const updates: MetricUpdate[] = [
      { name: 'unknown_a', labels: {}, value: 1 },
      { name: 'unknown_a', labels: {}, value: 2 },
      { name: 'unknown_b', labels: {}, value: 3 },
    ];

    updater.update(updates);
    // Should warn once for unknown_a and once for unknown_b
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('multiple updates overwrite previous values', async () => {
    const { registry, metrics } = createMetricsRegistry();
    const updater = createMetricsUpdater(metrics);

    const labels = { device_name: 'sw-core', device_mac: '11:22:33:44:55:66', device_type: 'usw', site: 'default' };

    updater.update([{ name: 'unifi_device_up', labels, value: 1 }]);
    updater.update([{ name: 'unifi_device_up', labels, value: 0 }]);

    const output = await registry.metrics();
    // Should contain 0, not 1 (overwritten)
    const lines = output.split('\n').filter(l => l.includes('unifi_device_up{'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(' 0');
  });
});
