import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

// Mock all dependency modules
vi.mock('../../unifi/client.js', () => ({
  createUnifiClient: vi.fn(),
}));

vi.mock('../../metrics/registry.js', () => ({
  createMetricsRegistry: vi.fn(),
}));

vi.mock('../../metrics/updater.js', () => ({
  createMetricsUpdater: vi.fn(),
}));

vi.mock('../../metrics/server.js', () => ({
  createMetricsServer: vi.fn(),
}));

vi.mock('../../collectors/device-collector.js', () => ({
  createDeviceCollector: vi.fn(),
}));

vi.mock('../../collectors/client-collector.js', () => ({
  createClientCollector: vi.fn(),
}));

vi.mock('../../collectors/rf-collector.js', () => ({
  createRfCollector: vi.fn(),
}));

vi.mock('../../collectors/alarm-collector.js', () => ({
  createAlarmCollector: vi.fn(),
}));

vi.mock('../../collectors/dpi-collector.js', () => ({
  createDpiCollector: vi.fn(),
}));

vi.mock('../../collectors/rogue-collector.js', () => ({
  createRogueCollector: vi.fn(),
}));

vi.mock('../../collectors/network-collector.js', () => ({
  createNetworkCollector: vi.fn(),
}));

vi.mock('../../collectors/health-collector.js', () => ({
  createHealthCollector: vi.fn(),
}));

vi.mock('../../scheduler/scheduler.js', () => ({
  createScheduler: vi.fn(),
}));

vi.mock('../../websocket/event-router.js', () => ({
  createEventRouter: vi.fn(),
}));

vi.mock('../../websocket/event-buffer.js', () => {
  return {
    EventBuffer: class MockEventBuffer {
      push = vi.fn();
      drain = vi.fn().mockReturnValue([]);
      size = 0;
      constructor(public maxSize?: number) {}
    },
  };
});

vi.mock('../../websocket/listener.js', () => ({
  createWebSocketListener: vi.fn(),
}));

import { createPipeline } from '../pipeline.js';
import { createUnifiClient } from '../../unifi/client.js';
import { createMetricsRegistry } from '../../metrics/registry.js';
import { createMetricsUpdater } from '../../metrics/updater.js';
import { createMetricsServer } from '../../metrics/server.js';
import { createDeviceCollector } from '../../collectors/device-collector.js';
import { createClientCollector } from '../../collectors/client-collector.js';
import { createRfCollector } from '../../collectors/rf-collector.js';
import { createAlarmCollector } from '../../collectors/alarm-collector.js';
import { createDpiCollector } from '../../collectors/dpi-collector.js';
import { createRogueCollector } from '../../collectors/rogue-collector.js';
import { createNetworkCollector } from '../../collectors/network-collector.js';
import { createHealthCollector } from '../../collectors/health-collector.js';
import { createScheduler } from '../../scheduler/scheduler.js';
import { createEventRouter } from '../../websocket/event-router.js';
import { EventBuffer } from '../../websocket/event-buffer.js';
import { createWebSocketListener } from '../../websocket/listener.js';
import type { SentinelConfig } from '../../config/schema.js';

function makeConfig(overrides?: Partial<SentinelConfig>): SentinelConfig {
  return {
    unifi: { host: 'test-host', site: 'default', verify_ssl: false },
    database: {
      path: './data/sentinel.db',
      wal_mode: true,
      batch_size: 100,
      flush_interval_ms: 5000,
      retention: { raw_days: 7, hourly_days: 90, daily_days: 365 },
    },
    logging: { level: 'info', pretty: false },
    metrics: { enabled: true, port: 9090 },
    collection: {
      intervals: {
        fast_ms: 30000,
        medium_ms: 120000,
        slow_ms: 300000,
        rare_ms: 900000,
      },
      comprehensive_interval_ms: 900000,
      event_buffer_size: 1000,
    },
    ...overrides,
  };
}

function makeCollector(name: string, intervalMs: number) {
  return { name, intervalMs, collect: vi.fn() };
}

describe('createPipeline', () => {
  let mockClient: { connect: Mock; get: Mock; post: Mock; axios: object; profile: object | null };
  let mockScheduler: { start: Mock; stop: Mock; runAll: Mock; running: boolean };
  let mockRouter: { on: Mock; onCritical: Mock; route: Mock };
  let mockWsListener: { start: Mock; stop: Mock; connected: boolean };
  let mockMetricsServer: { close: Mock; port: number };
  let mockUpdater: { update: Mock };
  let mockRegistry: object;
  let mockMetrics: object;
  let capturedOnResult: (name: string, result: { metrics: unknown[] }) => void;
  let capturedOnCritical: (event: { key: string }) => void;

  beforeEach(() => {
    vi.clearAllMocks();

    mockClient = {
      connect: vi.fn().mockResolvedValue(undefined),
      get: vi.fn().mockResolvedValue({ data: {} }),
      post: vi.fn().mockResolvedValue({ data: {} }),
      axios: { defaults: { jar: {} } },
      profile: { type: 'network-application', port: 443, apiPrefix: '/proxy/network' },
    };
    (createUnifiClient as Mock).mockReturnValue(mockClient);

    mockRegistry = {};
    mockMetrics = {};
    (createMetricsRegistry as Mock).mockReturnValue({ registry: mockRegistry, metrics: mockMetrics });

    mockUpdater = { update: vi.fn() };
    (createMetricsUpdater as Mock).mockReturnValue(mockUpdater);

    mockMetricsServer = { close: vi.fn().mockResolvedValue(undefined), port: 9090 };
    (createMetricsServer as Mock).mockResolvedValue(mockMetricsServer);

    // Mock all 8 collector factories
    (createDeviceCollector as Mock).mockReturnValue(makeCollector('device', 30000));
    (createClientCollector as Mock).mockReturnValue(makeCollector('client', 30000));
    (createRfCollector as Mock).mockReturnValue(makeCollector('rf', 120000));
    (createHealthCollector as Mock).mockReturnValue(makeCollector('health', 120000));
    (createAlarmCollector as Mock).mockReturnValue(makeCollector('alarm', 300000));
    (createDpiCollector as Mock).mockReturnValue(makeCollector('dpi', 300000));
    (createNetworkCollector as Mock).mockReturnValue(makeCollector('network', 300000));
    (createRogueCollector as Mock).mockReturnValue(makeCollector('rogue', 900000));

    mockScheduler = {
      start: vi.fn(),
      stop: vi.fn(),
      runAll: vi.fn().mockResolvedValue(undefined),
      running: false,
    };
    (createScheduler as Mock).mockImplementation((opts: { onResult: typeof capturedOnResult }) => {
      capturedOnResult = opts.onResult;
      return mockScheduler;
    });

    mockRouter = { on: vi.fn(), onCritical: vi.fn(), route: vi.fn() };
    (createEventRouter as Mock).mockImplementation(() => {
      return {
        ...mockRouter,
        onCritical: vi.fn((handler: typeof capturedOnCritical) => {
          capturedOnCritical = handler;
        }),
      };
    });

    mockWsListener = { start: vi.fn(), stop: vi.fn(), connected: false };
    (createWebSocketListener as Mock).mockReturnValue(mockWsListener);
  });

  it('start() creates UniFi client and connects', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    expect(createUnifiClient).toHaveBeenCalledWith(config, expect.anything());
    expect(mockClient.connect).toHaveBeenCalled();
  });

  it('start() creates metrics registry, updater, and server', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    expect(createMetricsRegistry).toHaveBeenCalled();
    expect(createMetricsUpdater).toHaveBeenCalledWith(mockMetrics, expect.anything());
    expect(createMetricsServer).toHaveBeenCalledWith(mockRegistry, 9090, expect.anything());
  });

  it('start() does not create metrics server when metrics disabled', async () => {
    const config = makeConfig({ metrics: { enabled: false, port: 9090 } });
    const pipeline = createPipeline(config);

    await pipeline.start();

    expect(createMetricsServer).not.toHaveBeenCalled();
  });

  it('start() instantiates all 8 collectors', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    expect(createDeviceCollector).toHaveBeenCalled();
    expect(createClientCollector).toHaveBeenCalled();
    expect(createRfCollector).toHaveBeenCalled();
    expect(createHealthCollector).toHaveBeenCalled();
    expect(createAlarmCollector).toHaveBeenCalled();
    expect(createDpiCollector).toHaveBeenCalled();
    expect(createNetworkCollector).toHaveBeenCalled();
    expect(createRogueCollector).toHaveBeenCalled();
  });

  it('start() creates scheduler with all 8 collectors using config intervals', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    expect(createScheduler).toHaveBeenCalledWith(
      expect.objectContaining({
        collectors: expect.arrayContaining([
          expect.objectContaining({ name: 'device', intervalMs: 30000 }),
          expect.objectContaining({ name: 'client', intervalMs: 30000 }),
          expect.objectContaining({ name: 'rf', intervalMs: 120000 }),
          expect.objectContaining({ name: 'health', intervalMs: 120000 }),
          expect.objectContaining({ name: 'alarm', intervalMs: 300000 }),
          expect.objectContaining({ name: 'dpi', intervalMs: 300000 }),
          expect.objectContaining({ name: 'network', intervalMs: 300000 }),
          expect.objectContaining({ name: 'rogue', intervalMs: 900000 }),
        ]),
        client: mockClient,
        site: 'default',
        onResult: expect.any(Function),
      }),
    );
  });

  it('onResult callback calls updater.update with result.metrics', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    const fakeMetrics = [{ name: 'unifi_device_up', labels: {}, value: 1 }];
    capturedOnResult('device', { metrics: fakeMetrics });

    expect(mockUpdater.update).toHaveBeenCalledWith(fakeMetrics);
  });

  it('critical event handler calls scheduler.runAll()', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    capturedOnCritical({ key: 'EVT_AP_Lost' });

    expect(mockScheduler.runAll).toHaveBeenCalled();
  });

  it('start() creates event buffer with configured size', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    // WebSocket listener receives the event buffer; verify it was created
    expect(createWebSocketListener).toHaveBeenCalledWith(
      expect.objectContaining({
        eventBuffer: expect.objectContaining({ maxSize: 1000 }),
      }),
    );
  });

  it('start() creates WebSocket listener and starts it', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    expect(createWebSocketListener).toHaveBeenCalled();
    expect(mockWsListener.start).toHaveBeenCalled();
  });

  it('start() starts scheduler', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    expect(mockScheduler.start).toHaveBeenCalled();
  });

  it('stop() shuts down in reverse order: ws -> scheduler -> metrics', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    const order: string[] = [];
    mockWsListener.stop.mockImplementation(() => order.push('ws'));
    mockScheduler.stop.mockImplementation(() => order.push('scheduler'));
    mockMetricsServer.close.mockImplementation(() => {
      order.push('metrics');
      return Promise.resolve();
    });

    await pipeline.stop();

    expect(order).toEqual(['ws', 'scheduler', 'metrics']);
  });

  it('status reports scheduler running, websocket connected, metricsPort', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    // Before we read status, set values
    mockScheduler.running = true;
    mockWsListener.connected = true;

    const status = pipeline.status;
    expect(status).toEqual({
      scheduler: true,
      websocket: true,
      metricsPort: 9090,
    });
  });

  it('collectors use config interval overrides', async () => {
    const config = makeConfig({
      collection: {
        intervals: {
          fast_ms: 10000,
          medium_ms: 60000,
          slow_ms: 180000,
          rare_ms: 600000,
        },
        comprehensive_interval_ms: 900000,
        event_buffer_size: 500,
      },
    });
    const pipeline = createPipeline(config);

    await pipeline.start();

    expect(createScheduler).toHaveBeenCalledWith(
      expect.objectContaining({
        collectors: expect.arrayContaining([
          expect.objectContaining({ name: 'device', intervalMs: 10000 }),
          expect.objectContaining({ name: 'client', intervalMs: 10000 }),
          expect.objectContaining({ name: 'rf', intervalMs: 60000 }),
          expect.objectContaining({ name: 'health', intervalMs: 60000 }),
          expect.objectContaining({ name: 'alarm', intervalMs: 180000 }),
          expect.objectContaining({ name: 'dpi', intervalMs: 180000 }),
          expect.objectContaining({ name: 'network', intervalMs: 180000 }),
          expect.objectContaining({ name: 'rogue', intervalMs: 600000 }),
        ]),
      }),
    );
  });
});
