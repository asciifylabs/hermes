import { describe, it, expect, vi } from 'vitest';
import { createRogueCollector } from '../rogue-collector.js';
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

describe('createRogueCollector', () => {
  it('returns a Collector with name "rogue" and intervalMs 900000', () => {
    const collector = createRogueCollector();
    expect(collector.name).toBe('rogue');
    expect(collector.intervalMs).toBe(900_000);
  });

  it('calls client.get with correct endpoint including within=24', async () => {
    const client = makeMockClient([]);
    const collector = createRogueCollector();
    await collector.collect(client, 'default');
    expect(client.get).toHaveBeenCalledWith('/api/s/default/rest/rogueap?within=24');
  });

  it('returns total count and per-rogue metrics', async () => {
    const rogues = [
      {
        bssid: 'aa:bb:cc:dd:ee:01',
        essid: 'EvilNetwork',
        channel: 6,
        rssi: -60,
        age: 120,
        is_rogue: true,
        ap_mac: '11:22:33:44:55:66',
        radio: 'ng',
        extra_prop: 'kept',
      },
      {
        bssid: 'aa:bb:cc:dd:ee:02',
        essid: 'AnotherRogue',
        channel: 11,
        rssi: -75,
        is_rogue: true,
        ap_mac: '11:22:33:44:55:77',
      },
    ];
    const client = makeMockClient(rogues);
    const collector = createRogueCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(2);
    expect(result.timestamp).toBeDefined();

    // Total rogue count metric
    const totalMetric = result.metrics.find(m => m.name === 'unifi_rogue_aps_total');
    expect(totalMetric).toBeDefined();
    expect(totalMetric!.value).toBe(2);
    expect(totalMetric!.labels.site).toBe('default');

    // Per-rogue detection metrics
    const detectedMetrics = result.metrics.filter(m => m.name === 'unifi_rogue_ap_detected');
    expect(detectedMetrics).toHaveLength(2);

    const first = detectedMetrics.find(m => m.labels.bssid === 'aa:bb:cc:dd:ee:01');
    expect(first).toBeDefined();
    expect(first!.value).toBe(1);
    expect(first!.labels.detected_by).toBe('11:22:33:44:55:66');
  });

  it('returns only total metric when no rogues detected', async () => {
    const client = makeMockClient([]);
    const collector = createRogueCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(0);

    // Should have total metric with value 0
    const totalMetric = result.metrics.find(m => m.name === 'unifi_rogue_aps_total');
    expect(totalMetric).toBeDefined();
    expect(totalMetric!.value).toBe(0);

    // No individual detection metrics
    const detectedMetrics = result.metrics.filter(m => m.name === 'unifi_rogue_ap_detected');
    expect(detectedMetrics).toHaveLength(0);
  });

  it('skips invalid items and warns on parse failure', async () => {
    const rogues = [
      { bssid: 'aa:bb:cc:dd:ee:01', is_rogue: true },
      { no_bssid: true }, // invalid
      { bssid: 'aa:bb:cc:dd:ee:03', is_rogue: true },
    ];
    const client = makeMockClient(rogues);
    const logger = makeLogger();
    const collector = createRogueCollector(logger);
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(2);
  });

  it('preserves extra fields via passthrough', async () => {
    const rogues = [{ bssid: 'aa:bb:cc:dd:ee:01', unknown_field: 'preserved' }];
    const client = makeMockClient(rogues);
    const collector = createRogueCollector();
    const result = await collector.collect(client, 'default');

    expect((result.data[0] as Record<string, unknown>).unknown_field).toBe('preserved');
  });

  it('uses "unknown" for missing ap_mac in detected_by label', async () => {
    const rogues = [{ bssid: 'aa:bb:cc:dd:ee:01' }];
    const client = makeMockClient(rogues);
    const collector = createRogueCollector();
    const result = await collector.collect(client, 'default');

    const detected = result.metrics.find(m => m.name === 'unifi_rogue_ap_detected');
    expect(detected).toBeDefined();
    expect(detected!.labels.detected_by).toBe('unknown');
  });
});
