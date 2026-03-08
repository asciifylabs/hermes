import { describe, it, expect, vi } from 'vitest';
import { createRfCollector } from '../rf-collector.js';
import type { UnifiClient } from '../../unifi/client.js';

function makeMockClient(responseData: unknown[]): UnifiClient {
  return {
    get: vi.fn().mockResolvedValue({ data: { data: responseData } }),
    post: vi.fn(),
    connect: vi.fn(),
    profile: null,
    axios: {} as never,
  } as unknown as UnifiClient;
}

function makeLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    child: vi.fn(() => ({
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    })),
  } as never;
}

describe('createRfCollector', () => {
  it('returns a Collector with name "rf" and intervalMs 120000', () => {
    const collector = createRfCollector();
    expect(collector.name).toBe('rf');
    expect(collector.intervalMs).toBe(120000);
  });

  it('calls client.get with correct endpoint', async () => {
    const client = makeMockClient([]);
    const collector = createRfCollector();
    await collector.collect(client, 'default');
    expect(client.get).toHaveBeenCalledWith('/api/s/default/stat/device');
  });

  it('extracts radio stats from APs only (type=uap)', async () => {
    const devices = [
      {
        mac: 'ap:00:00:00:00:01',
        type: 'uap',
        name: 'AP-Office',
        state: 1,
        radio_table_stats: [
          { radio: 'ng', cu_total: 45, satisfaction: 88, channel: 6, tx_power: 20 },
          { radio: 'na', cu_total: 20, satisfaction: 95, channel: 36, tx_power: 23 },
        ],
      },
      {
        mac: 'sw:00:00:00:00:01',
        type: 'usw',
        name: 'Switch-24',
        state: 1,
      },
    ];
    const client = makeMockClient(devices);
    const collector = createRfCollector();
    const result = await collector.collect(client, 'default');

    // Should have data for 2 radios from the AP, not the switch
    expect(result.data).toHaveLength(2);
  });

  it('returns channel utilization ratio metrics', async () => {
    const devices = [
      {
        mac: 'ap:00:00:00:00:01',
        type: 'uap',
        name: 'AP-Office',
        radio_table_stats: [
          { radio: 'ng', cu_total: 45, satisfaction: 88 },
        ],
      },
    ];
    const client = makeMockClient(devices);
    const collector = createRfCollector();
    const result = await collector.collect(client, 'default');

    const cuMetric = result.metrics.find(m => m.name === 'unifi_radio_channel_utilization_ratio');
    expect(cuMetric).toBeDefined();
    expect(cuMetric!.value).toBeCloseTo(0.45);
    expect(cuMetric!.labels.device_mac).toBe('ap:00:00:00:00:01');
    expect(cuMetric!.labels.device_name).toBe('AP-Office');
    expect(cuMetric!.labels.device_type).toBe('uap');
    expect(cuMetric!.labels.site).toBe('default');
    expect(cuMetric!.labels.radio).toBe('ng');
  });

  it('returns satisfaction ratio metrics', async () => {
    const devices = [
      {
        mac: 'ap:00:00:00:00:01',
        type: 'uap',
        name: 'AP-Office',
        radio_table_stats: [
          { radio: 'na', cu_total: 20, satisfaction: 95 },
        ],
      },
    ];
    const client = makeMockClient(devices);
    const collector = createRfCollector();
    const result = await collector.collect(client, 'default');

    const satMetric = result.metrics.find(m => m.name === 'unifi_radio_satisfaction_ratio');
    expect(satMetric).toBeDefined();
    expect(satMetric!.value).toBeCloseTo(0.95);
    expect(satMetric!.labels.radio).toBe('na');
  });

  it('skips APs without radio_table_stats', async () => {
    const devices = [
      {
        mac: 'ap:00:00:00:00:01',
        type: 'uap',
        name: 'AP-Office',
        // no radio_table_stats
      },
    ];
    const client = makeMockClient(devices);
    const collector = createRfCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(0);
    expect(result.metrics).toHaveLength(0);
  });

  it('handles multiple radios per AP', async () => {
    const devices = [
      {
        mac: 'ap:00:00:00:00:01',
        type: 'uap',
        name: 'AP-LR',
        radio_table_stats: [
          { radio: 'ng', cu_total: 30, satisfaction: 80 },
          { radio: 'na', cu_total: 15, satisfaction: 92 },
          { radio: 'a6', cu_total: 5, satisfaction: 99 },
        ],
      },
    ];
    const client = makeMockClient(devices);
    const collector = createRfCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(3);
    // 2 metrics per radio (cu + satisfaction) = 6 metrics
    const cuMetrics = result.metrics.filter(m => m.name === 'unifi_radio_channel_utilization_ratio');
    const satMetrics = result.metrics.filter(m => m.name === 'unifi_radio_satisfaction_ratio');
    expect(cuMetrics).toHaveLength(3);
    expect(satMetrics).toHaveLength(3);
  });

  it('skips metrics when cu_total or satisfaction is missing', async () => {
    const devices = [
      {
        mac: 'ap:00:00:00:00:01',
        type: 'uap',
        name: 'AP-Office',
        radio_table_stats: [
          { radio: 'ng' }, // no cu_total, no satisfaction
        ],
      },
    ];
    const client = makeMockClient(devices);
    const collector = createRfCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(1);
    expect(result.metrics).toHaveLength(0);
  });

  it('handles empty device list', async () => {
    const client = makeMockClient([]);
    const collector = createRfCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(0);
    expect(result.metrics).toHaveLength(0);
  });
});
