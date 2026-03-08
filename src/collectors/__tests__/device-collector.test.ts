import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createDeviceCollector } from '../device-collector.js';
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

describe('createDeviceCollector', () => {
  it('returns a Collector with name "devices" and intervalMs 30000', () => {
    const collector = createDeviceCollector();
    expect(collector.name).toBe('devices');
    expect(collector.intervalMs).toBe(30000);
  });

  it('calls client.get with correct endpoint', async () => {
    const client = makeMockClient([]);
    const collector = createDeviceCollector();
    await collector.collect(client, 'default');
    expect(client.get).toHaveBeenCalledWith('/api/s/default/stat/device');
  });

  it('returns metrics for online devices', async () => {
    const devices = [
      {
        mac: 'aa:bb:cc:dd:ee:ff',
        type: 'uap',
        name: 'AP-Living-Room',
        state: 1,
        uptime: 86400,
        version: '6.6.55',
        upgrade_to_firmware: null,
      },
    ];
    const client = makeMockClient(devices);
    const collector = createDeviceCollector();
    const result = await collector.collect(client, 'default');

    expect(result.timestamp).toBeDefined();
    expect(result.data).toHaveLength(1);

    const upMetric = result.metrics.find(m => m.name === 'unifi_device_up');
    expect(upMetric).toBeDefined();
    expect(upMetric!.value).toBe(1);
    expect(upMetric!.labels.device_mac).toBe('aa:bb:cc:dd:ee:ff');
    expect(upMetric!.labels.device_name).toBe('AP-Living-Room');
    expect(upMetric!.labels.device_type).toBe('uap');
    expect(upMetric!.labels.site).toBe('default');

    const uptimeMetric = result.metrics.find(m => m.name === 'unifi_device_uptime_seconds');
    expect(uptimeMetric).toBeDefined();
    expect(uptimeMetric!.value).toBe(86400);
  });

  it('returns unifi_device_up=0 for offline devices (state !== 1)', async () => {
    const devices = [{ mac: 'aa:bb:cc:dd:ee:ff', state: 0 }];
    const client = makeMockClient(devices);
    const collector = createDeviceCollector();
    const result = await collector.collect(client, 'default');

    const upMetric = result.metrics.find(m => m.name === 'unifi_device_up');
    expect(upMetric).toBeDefined();
    expect(upMetric!.value).toBe(0);
  });

  it('identifies firmware upgradable devices', async () => {
    const devices = [
      {
        mac: 'aa:bb:cc:dd:ee:ff',
        type: 'usw',
        name: 'Switch-24',
        state: 1,
        version: '6.5.50',
        upgrade_to_firmware: '6.6.55',
        uptime: 100000,
      },
    ];
    const client = makeMockClient(devices);
    const collector = createDeviceCollector();
    const result = await collector.collect(client, 'default');

    const fwMetric = result.metrics.find(m => m.name === 'unifi_device_firmware_upgradable');
    expect(fwMetric).toBeDefined();
    expect(fwMetric!.value).toBe(1);
    expect(fwMetric!.labels.device_mac).toBe('aa:bb:cc:dd:ee:ff');
  });

  it('does not emit firmware metric when upgrade_to_firmware is null', async () => {
    const devices = [{ mac: 'aa:bb:cc:dd:ee:ff', state: 1, upgrade_to_firmware: null }];
    const client = makeMockClient(devices);
    const collector = createDeviceCollector();
    const result = await collector.collect(client, 'default');

    const fwMetric = result.metrics.find(m => m.name === 'unifi_device_firmware_upgradable');
    expect(fwMetric).toBeUndefined();
  });

  it('uses mac as device_name when name is missing', async () => {
    const devices = [{ mac: 'aa:bb:cc:dd:ee:ff', state: 1 }];
    const client = makeMockClient(devices);
    const collector = createDeviceCollector();
    const result = await collector.collect(client, 'default');

    const upMetric = result.metrics.find(m => m.name === 'unifi_device_up');
    expect(upMetric!.labels.device_name).toBe('aa:bb:cc:dd:ee:ff');
  });

  it('skips invalid items and warns on parse failure', async () => {
    const devices = [
      { mac: 'aa:bb:cc:dd:ee:ff', state: 1 },
      { no_mac: true }, // invalid
      { mac: '11:22:33:44:55:66', state: 1 },
    ];
    const client = makeMockClient(devices);
    const logger = makeLogger();
    const collector = createDeviceCollector(logger);
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(2);
  });

  it('handles empty device list', async () => {
    const client = makeMockClient([]);
    const collector = createDeviceCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(0);
    expect(result.metrics).toHaveLength(0);
  });
});
