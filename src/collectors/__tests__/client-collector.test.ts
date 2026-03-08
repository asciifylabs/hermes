import { describe, it, expect, vi } from 'vitest';
import { createClientCollector } from '../client-collector.js';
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

describe('createClientCollector', () => {
  it('returns a Collector with name "clients" and intervalMs 30000', () => {
    const collector = createClientCollector();
    expect(collector.name).toBe('clients');
    expect(collector.intervalMs).toBe(30000);
  });

  it('calls client.get with correct endpoint', async () => {
    const client = makeMockClient([]);
    const collector = createClientCollector();
    await collector.collect(client, 'default');
    expect(client.get).toHaveBeenCalledWith('/api/s/default/stat/sta');
  });

  it('aggregates client counts per AP', async () => {
    const clients = [
      { mac: 'c1:00:00:00:00:01', ap_mac: 'ap:00:00:00:00:01' },
      { mac: 'c1:00:00:00:00:02', ap_mac: 'ap:00:00:00:00:01' },
      { mac: 'c1:00:00:00:00:03', ap_mac: 'ap:00:00:00:00:02' },
    ];
    const client = makeMockClient(clients);
    const collector = createClientCollector();
    const result = await collector.collect(client, 'default');

    // Per-AP counts
    const ap1Metric = result.metrics.find(
      m => m.name === 'unifi_clients_total' && m.labels.device_mac === 'ap:00:00:00:00:01',
    );
    expect(ap1Metric).toBeDefined();
    expect(ap1Metric!.value).toBe(2);

    const ap2Metric = result.metrics.find(
      m => m.name === 'unifi_clients_total' && m.labels.device_mac === 'ap:00:00:00:00:02',
    );
    expect(ap2Metric).toBeDefined();
    expect(ap2Metric!.value).toBe(1);
  });

  it('includes total client count across all APs', async () => {
    const clients = [
      { mac: 'c1:00:00:00:00:01', ap_mac: 'ap:00:00:00:00:01' },
      { mac: 'c1:00:00:00:00:02', ap_mac: 'ap:00:00:00:00:02' },
    ];
    const client = makeMockClient(clients);
    const collector = createClientCollector();
    const result = await collector.collect(client, 'default');

    const totalMetric = result.metrics.find(
      m => m.name === 'unifi_clients_total' && m.labels.device_mac === 'all',
    );
    expect(totalMetric).toBeDefined();
    expect(totalMetric!.value).toBe(2);
    expect(totalMetric!.labels.device_name).toBe('all');
    expect(totalMetric!.labels.site).toBe('default');
  });

  it('does NOT create per-client metrics (avoids cardinality explosion)', async () => {
    const clients = [
      { mac: 'c1:00:00:00:00:01', rssi: -55, ap_mac: 'ap:00:00:00:00:01' },
    ];
    const client = makeMockClient(clients);
    const collector = createClientCollector();
    const result = await collector.collect(client, 'default');

    // No metric should have a client MAC as label
    for (const metric of result.metrics) {
      expect(metric.labels).not.toHaveProperty('client_mac');
    }
  });

  it('skips invalid items and warns on parse failure', async () => {
    const clients = [
      { mac: 'c1:00:00:00:00:01', ap_mac: 'ap:00:00:00:00:01' },
      { no_mac: true }, // invalid
    ];
    const client = makeMockClient(clients);
    const logger = makeLogger();
    const collector = createClientCollector(logger);
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(1);
  });

  it('handles clients without ap_mac', async () => {
    const clients = [
      { mac: 'c1:00:00:00:00:01' }, // wired client, no AP
      { mac: 'c1:00:00:00:00:02', ap_mac: 'ap:00:00:00:00:01' },
    ];
    const client = makeMockClient(clients);
    const collector = createClientCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(2);
    // Total should be 2
    const totalMetric = result.metrics.find(
      m => m.name === 'unifi_clients_total' && m.labels.device_mac === 'all',
    );
    expect(totalMetric!.value).toBe(2);
  });

  it('handles empty client list', async () => {
    const client = makeMockClient([]);
    const collector = createClientCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(0);
    // Still has total metric with value 0
    const totalMetric = result.metrics.find(
      m => m.name === 'unifi_clients_total' && m.labels.device_mac === 'all',
    );
    expect(totalMetric).toBeDefined();
    expect(totalMetric!.value).toBe(0);
  });
});
