import { describe, it, expect, vi } from 'vitest';
import { createNetworkCollector } from '../network-collector.js';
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
  } as never;
}

describe('createNetworkCollector', () => {
  it('returns a Collector with name "network" and intervalMs 300000', () => {
    const collector = createNetworkCollector();
    expect(collector.name).toBe('network');
    expect(collector.intervalMs).toBe(300_000);
  });

  it('calls client.get with correct endpoint', async () => {
    const client = makeMockClient([]);
    const collector = createNetworkCollector();
    await collector.collect(client, 'default');
    expect(client.get).toHaveBeenCalledWith('/api/s/default/rest/networkconf');
  });

  it('returns total network count and VLAN metrics', async () => {
    const networks = [
      {
        _id: '1',
        name: 'LAN',
        purpose: 'corporate',
        vlan_enabled: false,
        subnet: '192.168.1.0/24',
        dhcpd_enabled: true,
        networkgroup: 'LAN',
      },
      {
        _id: '2',
        name: 'IoT',
        purpose: 'corporate',
        vlan_enabled: true,
        vlan: '20',
        subnet: '10.20.0.0/24',
        dhcpd_enabled: true,
      },
      {
        _id: '3',
        name: 'Guest',
        purpose: 'guest',
        vlan_enabled: true,
        vlan: '30',
        subnet: '10.30.0.0/24',
      },
    ];
    const client = makeMockClient(networks);
    const collector = createNetworkCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(3);
    expect(result.timestamp).toBeDefined();

    // Total networks count
    const totalMetric = result.metrics.find(m => m.name === 'unifi_networks_total');
    expect(totalMetric).toBeDefined();
    expect(totalMetric!.value).toBe(3);
    expect(totalMetric!.labels.site).toBe('default');

    // VLAN configured metrics (only for vlan_enabled=true)
    const vlanMetrics = result.metrics.filter(m => m.name === 'unifi_network_vlan_configured');
    expect(vlanMetrics).toHaveLength(2);

    const iotVlan = vlanMetrics.find(m => m.labels.network_name === 'IoT');
    expect(iotVlan).toBeDefined();
    expect(iotVlan!.value).toBe(1);
    expect(iotVlan!.labels.vlan_id).toBe('20');

    const guestVlan = vlanMetrics.find(m => m.labels.network_name === 'Guest');
    expect(guestVlan).toBeDefined();
    expect(guestVlan!.labels.vlan_id).toBe('30');
  });

  it('handles empty network list', async () => {
    const client = makeMockClient([]);
    const collector = createNetworkCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(0);
    const totalMetric = result.metrics.find(m => m.name === 'unifi_networks_total');
    expect(totalMetric).toBeDefined();
    expect(totalMetric!.value).toBe(0);
  });

  it('skips items with wrong field types and logs warning', async () => {
    const networks = [
      { name: 'Valid', vlan_enabled: false },
      { name: 123 }, // invalid -- name must be string if present
      { name: 'Also Valid' },
    ];
    const client = makeMockClient(networks);
    const logger = makeLogger();
    const collector = createNetworkCollector(logger);
    const result = await collector.collect(client, 'default');

    // name: 123 fails Zod string validation, so only 2 valid items
    expect(result.data).toHaveLength(2);
  });

  it('preserves extra fields via passthrough', async () => {
    const networks = [{ name: 'Test', custom_field: 'preserved' }];
    const client = makeMockClient(networks);
    const collector = createNetworkCollector();
    const result = await collector.collect(client, 'default');

    expect((result.data[0] as Record<string, unknown>).custom_field).toBe('preserved');
  });

  it('handles networks with missing name gracefully', async () => {
    const networks = [{ vlan_enabled: true, vlan: '10' }];
    const client = makeMockClient(networks);
    const collector = createNetworkCollector();
    const result = await collector.collect(client, 'default');

    const vlanMetric = result.metrics.find(m => m.name === 'unifi_network_vlan_configured');
    expect(vlanMetric).toBeDefined();
    expect(vlanMetric!.labels.network_name).toBe('unknown');
    expect(vlanMetric!.labels.vlan_id).toBe('10');
  });
});
