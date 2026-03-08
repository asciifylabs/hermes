import { describe, it, expect, vi } from 'vitest';
import { createAlarmCollector } from '../alarm-collector.js';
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

describe('createAlarmCollector', () => {
  it('returns a Collector with name "alarms" and intervalMs 300000', () => {
    const collector = createAlarmCollector();
    expect(collector.name).toBe('alarms');
    expect(collector.intervalMs).toBe(300_000);
  });

  it('calls client.get with correct endpoint', async () => {
    const client = makeMockClient([]);
    const collector = createAlarmCollector();
    await collector.collect(client, 'default');
    expect(client.get).toHaveBeenCalledWith('/api/s/default/stat/alarm');
  });

  it('parses alarms and returns metrics grouped by category', async () => {
    const alarms = [
      {
        _id: '1',
        key: 'EVT_IPS_Alert',
        msg: 'Threat detected',
        datetime: '2026-01-01T00:00:00Z',
        catname: 'Intrusion Detection',
        inner_alert_severity: 'high',
        src_ip: '192.168.1.100',
        dst_ip: '10.0.0.1',
        extra_field: 'should pass through',
      },
      {
        _id: '2',
        key: 'EVT_IPS_Alert',
        msg: 'Another threat',
        catname: 'Intrusion Detection',
        inner_alert_severity: 'high',
      },
      {
        _id: '3',
        key: 'EVT_AD_Login',
        msg: 'Login attempt',
        catname: 'Admin Activity',
        inner_alert_severity: 'low',
      },
    ];
    const client = makeMockClient(alarms);
    const collector = createAlarmCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(3);
    expect(result.timestamp).toBeDefined();

    // Should have metrics grouped by category
    const idsMetric = result.metrics.find(
      m => m.name === 'unifi_alerts_total' && m.labels.category === 'Intrusion Detection',
    );
    expect(idsMetric).toBeDefined();
    expect(idsMetric!.value).toBe(2);
    expect(idsMetric!.labels.site).toBe('default');
    expect(idsMetric!.labels.severity).toBe('high');

    const adminMetric = result.metrics.find(
      m => m.name === 'unifi_alerts_total' && m.labels.category === 'Admin Activity',
    );
    expect(adminMetric).toBeDefined();
    expect(adminMetric!.value).toBe(1);
    expect(adminMetric!.labels.severity).toBe('low');
  });

  it('uses "unknown" for missing category and severity', async () => {
    const alarms = [{ key: 'EVT_Unknown' }];
    const client = makeMockClient(alarms);
    const collector = createAlarmCollector();
    const result = await collector.collect(client, 'default');

    const metric = result.metrics.find(m => m.name === 'unifi_alerts_total');
    expect(metric).toBeDefined();
    expect(metric!.labels.category).toBe('unknown');
    expect(metric!.labels.severity).toBe('unknown');
  });

  it('handles empty alarm list', async () => {
    const client = makeMockClient([]);
    const collector = createAlarmCollector();
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(0);
    expect(result.metrics).toHaveLength(0);
  });

  it('skips invalid items and logs warning', async () => {
    const alarms = [
      { key: 'EVT_Valid', catname: 'Test' },
      { not_a_key: true }, // missing required 'key' field
      { key: 'EVT_Also_Valid', catname: 'Test' },
    ];
    const client = makeMockClient(alarms);
    const logger = makeLogger();
    const collector = createAlarmCollector(logger);
    const result = await collector.collect(client, 'default');

    expect(result.data).toHaveLength(2);
  });

  it('preserves extra fields via passthrough', async () => {
    const alarms = [
      { key: 'EVT_Test', catname: 'Test', unknown_field: 'preserved' },
    ];
    const client = makeMockClient(alarms);
    const collector = createAlarmCollector();
    const result = await collector.collect(client, 'default');

    expect((result.data[0] as Record<string, unknown>).unknown_field).toBe('preserved');
  });
});
