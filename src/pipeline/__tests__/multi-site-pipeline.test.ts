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
    intelligence: {
      enabled: true,
      model: 'claude-haiku-4-20250506',
      deep_model: 'claude-sonnet-4-5-20250929',
      max_turns: 10,
      analysis_interval_ms: 900000,
      anomaly_threshold: 2.5,
      baseline_min_samples: 168,
    },
    api: {
      enabled: true,
      port: 3000,
      host: '127.0.0.1',
    },
    ...overrides,
  } as SentinelConfig;
}

function makeCollector(name: string, intervalMs: number) {
  return { name, intervalMs, collect: vi.fn() };
}

describe('multi-site pipeline', () => {
  let mockClient: { connect: Mock; get: Mock; post: Mock; axios: object; profile: object | null };
  let mockScheduler: { start: Mock; stop: Mock; runAll: Mock; running: boolean };
  let mockRouter: { on: Mock; onCritical: Mock; route: Mock };
  let mockWsListener: { start: Mock; stop: Mock; connected: boolean };
  let mockMetricsServer: { close: Mock; port: number };
  let mockUpdater: { update: Mock };
  let mockRegistry: object;
  let mockMetrics: object;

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
    (createScheduler as Mock).mockReturnValue(mockScheduler);

    mockRouter = { on: vi.fn(), onCritical: vi.fn(), route: vi.fn() };
    (createEventRouter as Mock).mockReturnValue({
      ...mockRouter,
      onCritical: vi.fn(),
    });

    mockWsListener = { start: vi.fn(), stop: vi.fn(), connected: false };
    (createWebSocketListener as Mock).mockReturnValue(mockWsListener);
  });

  it('creates one site pipeline for single-site config (backward compat)', async () => {
    const config = makeConfig();
    const pipeline = createPipeline(config);

    await pipeline.start();

    // Single site = 1 scheduler, 1 WebSocket listener
    expect(createScheduler).toHaveBeenCalledTimes(1);
    expect(createWebSocketListener).toHaveBeenCalledTimes(1);
    expect(createScheduler).toHaveBeenCalledWith(
      expect.objectContaining({ site: 'default' }),
    );
  });

  it('creates two site pipelines for multi-site config', async () => {
    const config = makeConfig({
      unifi: { host: 'test-host', site: 'default', sites: ['default', 'remote'], verify_ssl: false },
    });
    const pipeline = createPipeline(config);

    await pipeline.start();

    // Multi-site = 2 schedulers, 2 WebSocket listeners
    expect(createScheduler).toHaveBeenCalledTimes(2);
    expect(createWebSocketListener).toHaveBeenCalledTimes(2);
  });

  it('each site pipeline scheduler has the correct site parameter', async () => {
    const config = makeConfig({
      unifi: { host: 'test-host', site: 'default', sites: ['default', 'remote'], verify_ssl: false },
    });
    const pipeline = createPipeline(config);

    await pipeline.start();

    const schedulerCalls = (createScheduler as Mock).mock.calls;
    expect(schedulerCalls[0][0].site).toBe('default');
    expect(schedulerCalls[1][0].site).toBe('remote');
  });

  it('each site pipeline WebSocket listener has the correct site in the path', async () => {
    const config = makeConfig({
      unifi: { host: 'test-host', site: 'default', sites: ['default', 'remote'], verify_ssl: false },
    });
    const pipeline = createPipeline(config);

    await pipeline.start();

    const wsCalls = (createWebSocketListener as Mock).mock.calls;
    expect(wsCalls[0][0].site).toBe('default');
    expect(wsCalls[1][0].site).toBe('remote');
  });

  it('all site pipelines share the same UniFi client (single auth session)', async () => {
    const config = makeConfig({
      unifi: { host: 'test-host', site: 'default', sites: ['default', 'remote'], verify_ssl: false },
    });
    const pipeline = createPipeline(config);

    await pipeline.start();

    // Only one client created and connected
    expect(createUnifiClient).toHaveBeenCalledTimes(1);
    expect(mockClient.connect).toHaveBeenCalledTimes(1);
  });

  it('stop() shuts down all site pipelines', async () => {
    const stopFns: Mock[] = [];
    const wsStopFns: Mock[] = [];

    (createScheduler as Mock).mockImplementation(() => {
      const sched = {
        start: vi.fn(),
        stop: vi.fn(),
        runAll: vi.fn().mockResolvedValue(undefined),
        running: false,
      };
      stopFns.push(sched.stop);
      return sched;
    });

    (createWebSocketListener as Mock).mockImplementation(() => {
      const ws = { start: vi.fn(), stop: vi.fn(), connected: false };
      wsStopFns.push(ws.stop);
      return ws;
    });

    const config = makeConfig({
      unifi: { host: 'test-host', site: 'default', sites: ['default', 'remote'], verify_ssl: false },
    });
    const pipeline = createPipeline(config);

    await pipeline.start();
    await pipeline.stop();

    // Both schedulers stopped
    expect(stopFns).toHaveLength(2);
    stopFns.forEach(fn => expect(fn).toHaveBeenCalled());

    // Both WS listeners stopped
    expect(wsStopFns).toHaveLength(2);
    wsStopFns.forEach(fn => expect(fn).toHaveBeenCalled());
  });

  it('status reports combined state of all site pipelines', async () => {
    const schedulers: { start: Mock; stop: Mock; runAll: Mock; running: boolean }[] = [];
    const wsListeners: { start: Mock; stop: Mock; connected: boolean }[] = [];

    (createScheduler as Mock).mockImplementation(() => {
      const sched = {
        start: vi.fn(),
        stop: vi.fn(),
        runAll: vi.fn().mockResolvedValue(undefined),
        running: false,
      };
      schedulers.push(sched);
      return sched;
    });

    (createWebSocketListener as Mock).mockImplementation(() => {
      const ws = { start: vi.fn(), stop: vi.fn(), connected: false };
      wsListeners.push(ws);
      return ws;
    });

    const config = makeConfig({
      unifi: { host: 'test-host', site: 'default', sites: ['default', 'remote'], verify_ssl: false },
    });
    const pipeline = createPipeline(config);

    await pipeline.start();

    // Set one of each to true
    schedulers[0].running = true;
    wsListeners[1].connected = true;

    const status = pipeline.status;
    // scheduler = any running
    expect(status.scheduler).toBe(true);
    // websocket = any connected
    expect(status.websocket).toBe(true);
    expect(status.metricsPort).toBe(9090);
  });
});
