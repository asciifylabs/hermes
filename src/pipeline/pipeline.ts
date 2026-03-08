import pino from 'pino';
import type { SentinelConfig } from '../config/schema.js';
import type { Collector, CollectorResult } from '../collectors/types.js';
import { createUnifiClient } from '../unifi/client.js';
import { createMetricsRegistry } from '../metrics/registry.js';
import { createMetricsUpdater } from '../metrics/updater.js';
import { createMetricsServer, type MetricsServer } from '../metrics/server.js';
import { createDeviceCollector } from '../collectors/device-collector.js';
import { createClientCollector } from '../collectors/client-collector.js';
import { createRfCollector } from '../collectors/rf-collector.js';
import { createAlarmCollector } from '../collectors/alarm-collector.js';
import { createDpiCollector } from '../collectors/dpi-collector.js';
import { createRogueCollector } from '../collectors/rogue-collector.js';
import { createNetworkCollector } from '../collectors/network-collector.js';
import { createHealthCollector } from '../collectors/health-collector.js';
import { createScheduler, type Scheduler } from '../scheduler/scheduler.js';
import { createEventRouter } from '../websocket/event-router.js';
import { EventBuffer } from '../websocket/event-buffer.js';
import { createWebSocketListener, type WebSocketListener } from '../websocket/listener.js';
import type { UnifiEvent } from '../websocket/types.js';

export interface Pipeline {
  start(): Promise<void>;
  stop(): Promise<void>;
  readonly status: { scheduler: boolean; websocket: boolean; metricsPort: number };
}

/**
 * Override a collector's intervalMs with a config-driven value.
 */
function withInterval(collector: Collector, intervalMs: number): Collector {
  return {
    name: collector.name,
    intervalMs,
    collect: collector.collect.bind(collector),
  };
}

export function createPipeline(config: SentinelConfig, logger?: pino.Logger): Pipeline {
  const log = logger ?? pino({ level: 'silent' });
  const pipelineLog = log.child({ component: 'pipeline' });

  let scheduler: Scheduler | null = null;
  let wsListener: WebSocketListener | null = null;
  let metricsServer: MetricsServer | null = null;

  async function start(): Promise<void> {
    // 1. Create UniFi client and connect
    const client = createUnifiClient(config, log);
    await client.connect();

    // 2. Create metrics registry, updater, and optionally server
    const { registry, metrics } = createMetricsRegistry();
    const updater = createMetricsUpdater(metrics, log);

    if (config.metrics.enabled) {
      metricsServer = await createMetricsServer(registry, config.metrics.port, log);
    }

    // 3. Instantiate all 8 collectors with config-driven intervals
    const intervals = config.collection.intervals;
    const collectors: Collector[] = [
      withInterval(createDeviceCollector(log), intervals.fast_ms),
      withInterval(createClientCollector(log), intervals.fast_ms),
      withInterval(createRfCollector(log), intervals.medium_ms),
      withInterval(createHealthCollector(log), intervals.medium_ms),
      withInterval(createAlarmCollector(log), intervals.slow_ms),
      withInterval(createDpiCollector(log), intervals.slow_ms),
      withInterval(createNetworkCollector(log), intervals.slow_ms),
      withInterval(createRogueCollector(log), intervals.rare_ms),
    ];

    // 4. Create scheduler with onResult wired to updater
    scheduler = createScheduler({
      collectors,
      client,
      site: config.unifi.site,
      onResult: (name: string, result: CollectorResult) => {
        updater.update(result.metrics);
        pipelineLog.debug(
          { collector: name, metricCount: result.metrics.length },
          'collection complete',
        );
      },
      logger: log,
    });

    // 5. Create event router with onCritical -> scheduler.runAll()
    const router = createEventRouter(log);
    router.onCritical((event: UnifiEvent) => {
      pipelineLog.info({ key: event.key }, 'critical event, triggering immediate collection');
      scheduler!.runAll();
    });

    // 6. Create event buffer
    const eventBuffer = new EventBuffer<UnifiEvent>(config.collection.event_buffer_size);

    // 7. Create WebSocket listener
    const port = client.profile?.port ?? 443;
    const apiPrefix = client.profile?.apiPrefix ?? '';
    wsListener = createWebSocketListener({
      host: config.unifi.host,
      port,
      apiPrefix,
      site: config.unifi.site,
      cookieJar: (client.axios.defaults as { jar?: unknown }).jar as import('tough-cookie').CookieJar,
      verifySsl: config.unifi.verify_ssl,
      eventRouter: router,
      eventBuffer,
      refreshAuth: async () => {
        await client.get(`/api/s/${config.unifi.site}/stat/health`);
      },
      logger: log,
    });

    // 8. Start scheduler and WebSocket listener
    scheduler.start();
    wsListener.start();

    pipelineLog.info(
      { metricsPort: metricsServer?.port ?? 0 },
      'pipeline started',
    );
  }

  async function stop(): Promise<void> {
    // Shutdown in reverse order
    wsListener?.stop();
    scheduler?.stop();
    if (metricsServer) {
      await metricsServer.close();
    }

    pipelineLog.info('pipeline stopped');
  }

  return {
    start,
    stop,
    get status() {
      return {
        scheduler: scheduler?.running ?? false,
        websocket: wsListener?.connected ?? false,
        metricsPort: metricsServer?.port ?? 0,
      };
    },
  };
}
