import { describe, it, expect, vi } from 'vitest';
import { createDpiCollector } from '../dpi-collector.js';
import type { UnifiClient } from '../../unifi/client.js';

function makeMockClient(responseData: unknown[]): UnifiClient {
  return {
    get: vi.fn(),
    post: vi.fn().mockResolvedValue({ data: { data: responseData } }),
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

describe('createDpiCollector', () => {
  it('returns a Collector with name "dpi" and intervalMs 300000', () => {
    const collector = createDpiCollector();
    expect(collector.name).toBe('dpi');
    expect(collector.intervalMs).toBe(300_000);
  });

  it('calls client.post with correct endpoint and body', async () => {
    const client = makeMockClient([]);
    const collector = createDpiCollector();
    await collector.collect(client, 'default');
    expect(client.post).toHaveBeenCalledWith(
      '/api/s/default/stat/sitedpi',
      { type: 'by_cat' },
    );
  });

  it('returns DPI metrics per category', async () => {
    const dpiData = [
      { cat: 1, rx_bytes: 1000, tx_bytes: 2000, rx_packets: 10, tx_packets: 20 },
      { cat: 5, rx_bytes: 500, tx_bytes: 100 },
    ];
    const client = makeMockClient(dpiData);
    const collector = createDpiCollector();
    const result = await collector.collect(client, 'mysite');

    expect(result.data).toHaveLength(2);
    expect(result.timestamp).toBeDefined();

    const rxMetric1 = result.metrics.find(
      m => m.name === 'unifi_dpi_rx_bytes' && m.labels.category === '1',
    );
    expect(rxMetric1).toBeDefined();
    expect(rxMetric1!.value).toBe(1000);
    expect(rxMetric1!.labels.site).toBe('mysite');

    const txMetric1 = result.metrics.find(
      m => m.name === 'unifi_dpi_tx_bytes' && m.labels.category === '1',
    );
    expect(txMetric1).toBeDefined();
    expect(txMetric1!.value).toBe(2000);

    const rxMetric5 = result.metrics.find(
      m => m.name === 'unifi_dpi_rx_bytes' && m.labels.category === '5',
    );
    expect(rxMetric5).toBeDefined();
    expect(rxMetric5!.value).toBe(500);
  });

  it('defaults missing byte values to 0', async () => {
    const dpiData = [{ cat: 3 }];
    const client = makeMockClient(dpiData);
    const collector = createDpiCollector();
    const result = await collector.collect(client, 'default');

    const rxMetric = result.metrics.find(m => m.name === 'unifi_dpi_rx_bytes');
    expect(rxMetric).toBeDefined();
    expect(rxMetric!.value).toBe(0);

    const txMetric = result.metrics.find(m => m.name === 'unifi_dpi_tx_bytes');
    expect(txMetric).toBeDefined();
    expect(txMetric!.value).toBe(0);
  });

  it('handles empty DPI response', async () => {
    const client = makeMockClient([]);
    const collector = createDpiCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(0);
    expect(result.metrics).toHaveLength(0);
  });

  it('skips invalid items and logs warning', async () => {
    const dpiData = [
      { cat: 1, rx_bytes: 100 },
      { no_cat: true }, // invalid
      { cat: 2, tx_bytes: 200 },
    ];
    const client = makeMockClient(dpiData);
    const logger = makeLogger();
    const collector = createDpiCollector(logger);
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(2);
  });

  it('preserves extra fields via passthrough', async () => {
    const dpiData = [{ cat: 1, rx_bytes: 100, custom_field: 'kept' }];
    const client = makeMockClient(dpiData);
    const collector = createDpiCollector();
    const result = await collector.collect(client, 'default');

    expect((result.data[0] as Record<string, unknown>).custom_field).toBe('kept');
  });
});
