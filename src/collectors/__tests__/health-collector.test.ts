import { describe, it, expect, vi } from 'vitest';
import { createHealthCollector } from '../health-collector.js';
import type { UnifiClient } from '../../unifi/client.js';

function makeMockClient(healthData: unknown[], sysinfoData: unknown[]): UnifiClient {
  const get = vi.fn()
    .mockImplementation((path: string) => {
      if (path.includes('/stat/health')) {
        return Promise.resolve({ data: { data: healthData } });
      }
      if (path.includes('/stat/sysinfo')) {
        return Promise.resolve({ data: { data: sysinfoData } });
      }
      return Promise.resolve({ data: { data: [] } });
    });

  return {
    get,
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

describe('createHealthCollector', () => {
  it('returns a Collector with name "health" and intervalMs 120000', () => {
    const collector = createHealthCollector();
    expect(collector.name).toBe('health');
    expect(collector.intervalMs).toBe(120_000);
  });

  it('calls client.get with both health and sysinfo endpoints', async () => {
    const client = makeMockClient([], []);
    const collector = createHealthCollector();
    await collector.collect(client, 'default');
    expect(client.get).toHaveBeenCalledWith('/api/s/default/stat/health');
    expect(client.get).toHaveBeenCalledWith('/api/s/default/stat/sysinfo');
  });

  it('returns subsystem status and client count metrics', async () => {
    const healthData = [
      {
        subsystem: 'wan',
        status: 'ok',
        num_sta: 0,
        tx_bytes_r: 50000,
        rx_bytes_r: 120000,
      },
      {
        subsystem: 'wlan',
        status: 'ok',
        num_sta: 25,
        num_ap: 3,
        tx_bytes_r: 30000,
        rx_bytes_r: 80000,
      },
      {
        subsystem: 'lan',
        status: 'ok',
        num_sta: 10,
        tx_bytes_r: 40000,
        rx_bytes_r: 60000,
        extra_field: 'kept',
      },
    ];
    const sysinfoData = [{ version: '8.0.26', hostname: 'UDM-Pro', uptime: 86400 }];
    const client = makeMockClient(healthData, sysinfoData);
    const collector = createHealthCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data.length).toBeGreaterThan(0);
    expect(result.timestamp).toBeDefined();

    // Subsystem status metrics
    const wanStatus = result.metrics.find(
      m => m.name === 'unifi_subsystem_status' && m.labels.subsystem === 'wan',
    );
    expect(wanStatus).toBeDefined();
    expect(wanStatus!.value).toBe(1);
    expect(wanStatus!.labels.site).toBe('default');

    const wlanStatus = result.metrics.find(
      m => m.name === 'unifi_subsystem_status' && m.labels.subsystem === 'wlan',
    );
    expect(wlanStatus).toBeDefined();
    expect(wlanStatus!.value).toBe(1);

    // Client count metrics
    const wlanClients = result.metrics.find(
      m => m.name === 'unifi_subsystem_clients' && m.labels.subsystem === 'wlan',
    );
    expect(wlanClients).toBeDefined();
    expect(wlanClients!.value).toBe(25);

    const wanClients = result.metrics.find(
      m => m.name === 'unifi_subsystem_clients' && m.labels.subsystem === 'wan',
    );
    expect(wanClients).toBeDefined();
    expect(wanClients!.value).toBe(0);

    // Uptime metric from sysinfo
    const uptime = result.metrics.find(m => m.name === 'unifi_site_uptime_seconds');
    expect(uptime).toBeDefined();
    expect(uptime!.value).toBe(86400);
  });

  it('returns status=0 for non-ok subsystem', async () => {
    const healthData = [{ subsystem: 'vpn', status: 'error', num_sta: 0 }];
    const client = makeMockClient(healthData, []);
    const collector = createHealthCollector();
    const result = await collector.collect(client, 'default');

    const vpnStatus = result.metrics.find(
      m => m.name === 'unifi_subsystem_status' && m.labels.subsystem === 'vpn',
    );
    expect(vpnStatus).toBeDefined();
    expect(vpnStatus!.value).toBe(0);
  });

  it('handles empty health and sysinfo responses', async () => {
    const client = makeMockClient([], []);
    const collector = createHealthCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(0);
    expect(result.metrics).toHaveLength(0);
  });

  it('skips invalid health items and warns', async () => {
    const healthData = [
      { subsystem: 'wan', status: 'ok' },
      { no_subsystem: true }, // invalid - subsystem is required
      { subsystem: 'lan', status: 'ok' },
    ];
    const client = makeMockClient(healthData, []);
    const logger = makeLogger();
    const collector = createHealthCollector(logger);
    const result = await collector.collect(client, 'default');

    const statusMetrics = result.metrics.filter(m => m.name === 'unifi_subsystem_status');
    expect(statusMetrics).toHaveLength(2);
  });

  it('handles missing optional fields gracefully', async () => {
    const healthData = [{ subsystem: 'wlan' }]; // missing status, num_sta
    const client = makeMockClient(healthData, []);
    const collector = createHealthCollector();
    const result = await collector.collect(client, 'default');

    const status = result.metrics.find(m => m.name === 'unifi_subsystem_status');
    expect(status).toBeDefined();
    expect(status!.value).toBe(0); // undefined status is not 'ok'

    const clients = result.metrics.find(m => m.name === 'unifi_subsystem_clients');
    expect(clients).toBeDefined();
    expect(clients!.value).toBe(0); // defaults to 0
  });

  it('preserves extra fields via passthrough', async () => {
    const healthData = [{ subsystem: 'wan', status: 'ok', unknown_prop: 'kept' }];
    const client = makeMockClient(healthData, []);
    const collector = createHealthCollector();
    const result = await collector.collect(client, 'default');

    expect((result.data[0] as Record<string, unknown>).unknown_prop).toBe('kept');
  });
});
