import { describe, it, expect } from 'vitest';
import type { Collector, CollectorResult, MetricUpdate } from '../types.js';

describe('Collector types', () => {
  it('CollectorResult has required shape', () => {
    const result: CollectorResult = {
      timestamp: new Date().toISOString(),
      data: [{ mac: 'aa:bb:cc:dd:ee:ff', type: 'uap' }],
      metrics: [
        { name: 'unifi_device_up', labels: { device_mac: 'aa:bb:cc:dd:ee:ff' }, value: 1 },
      ],
    };

    expect(result.timestamp).toBeDefined();
    expect(result.data).toHaveLength(1);
    expect(result.metrics).toHaveLength(1);
    expect(result.metrics[0].name).toBe('unifi_device_up');
    expect(result.metrics[0].labels).toHaveProperty('device_mac');
    expect(result.metrics[0].value).toBe(1);
  });

  it('MetricUpdate has name, labels, and value', () => {
    const metric: MetricUpdate = {
      name: 'unifi_device_uptime_seconds',
      labels: { device_name: 'AP-LR', device_mac: 'aa:bb:cc:dd:ee:ff', device_type: 'uap', site: 'default' },
      value: 86400,
    };

    expect(metric.name).toBe('unifi_device_uptime_seconds');
    expect(metric.labels.device_name).toBe('AP-LR');
    expect(metric.value).toBe(86400);
  });

  it('Collector interface has name, intervalMs, and collect method', () => {
    const collector: Collector = {
      name: 'test-collector',
      intervalMs: 30000,
      collect: async () => ({
        timestamp: new Date().toISOString(),
        data: [],
        metrics: [],
      }),
    };

    expect(collector.name).toBe('test-collector');
    expect(collector.intervalMs).toBe(30000);
    expect(typeof collector.collect).toBe('function');
  });
});
