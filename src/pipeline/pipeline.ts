import pino from 'pino';
import type { SentinelConfig } from '../config/schema.js';
import { getEffectiveSites } from '../config/schema.js';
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
import { createCircuitBreaker } from '../intelligence/circuit-breaker.js';
import { createAnalysisQueue } from '../intelligence/analysis-queue.js';
import { createDegradedAnalysis, type DegradedAnalysis } from './degraded-analysis.js';
import { createAgent, type Agent } from '../intelligence/agent.js';

export interface Pipeline {
  start(): Promise<void>;
  stop(): Promise<void>;
  readonly status: { scheduler: boolean; websocket: boolean; metricsPort: number };
}

interface SitePipeline {
  scheduler: Scheduler;
  wsListener: WebSocketListener;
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

  const sitePipelines: SitePipeline[] = [];
  let metricsServer: MetricsServer | null = null;
  let degradedAnalysis: DegradedAnalysis | null = null;

  /**
   * Create collectors, scheduler, event router, event buffer, and WebSocket listener
   * for a single site. Returns the scheduler and WebSocket listener for lifecycle management.
   */
  function createSitePipeline(
    client: ReturnType<typeof createUnifiClient>,
    site: string,
    updater: ReturnType<typeof createMetricsUpdater>,
  ): SitePipeline {
    const siteLog = log.child({ site });

    // Instantiate all 8 collectors with config-driven intervals
    const intervals = config.collection.intervals;
    const collectors: Collector[] = [
      withInterval(createDeviceCollector(siteLog), intervals.fast_ms),
      withInterval(createClientCollector(siteLog), intervals.fast_ms),
      withInterval(createRfCollector(siteLog), intervals.medium_ms),
      withInterval(createHealthCollector(siteLog), intervals.medium_ms),
      withInterval(createAlarmCollector(siteLog), intervals.slow_ms),
      withInterval(createDpiCollector(siteLog), intervals.slow_ms),
      withInterval(createNetworkCollector(siteLog), intervals.slow_ms),
      withInterval(createRogueCollector(siteLog), intervals.rare_ms),
    ];

    // Create scheduler with onResult wired to updater
    const scheduler = createScheduler({
      collectors,
      client,
      site,
      onResult: (name: string, result: CollectorResult) => {
        updater.update(result.metrics);
        pipelineLog.debug(
          { collector: name, site, metricCount: result.metrics.length },
          'collection complete',
        );
      },
      logger: siteLog,
    });

    // Create event router with onCritical -> scheduler.runAll()
    const router = createEventRouter(siteLog);
    router.onCritical((event: UnifiEvent) => {
      pipelineLog.info({ key: event.key, site }, 'critical event, triggering immediate collection');
      scheduler.runAll();
    });

    // Create event buffer
    const eventBuffer = new EventBuffer<UnifiEvent>(config.collection.event_buffer_size);

    // Create WebSocket listener
    const port = client.profile?.port ?? 443;
    const apiPrefix = client.profile?.apiPrefix ?? '';
    const wsListener = createWebSocketListener({
      host: config.unifi.host,
      port,
      apiPrefix,
      site,
      cookieJar: (client.axios.defaults as { jar?: unknown }).jar as import('tough-cookie').CookieJar,
      verifySsl: config.unifi.verify_ssl,
      eventRouter: router,
      eventBuffer,
      refreshAuth: async () => {
        await client.get(`/api/s/${site}/stat/health`);
      },
      logger: siteLog,
    });

    return { scheduler, wsListener };
  }

  async function start(): Promise<void> {
    // 1. Create UniFi client and connect (shared across all sites)
    const client = createUnifiClient(config, log);
    await client.connect();

    // 2. Create metrics registry, updater, and optionally server (shared)
    const { registry, metrics, health } = createMetricsRegistry();
    const updater = createMetricsUpdater(metrics, log);

    if (config.metrics.enabled) {
      metricsServer = await createMetricsServer(registry, config.metrics.port, log);
    }

    // 3. Set up intelligence with circuit breaker (if configured)
    if (config.intelligence && process.env.ANTHROPIC_API_KEY) {
      try {
        const db = (await import('better-sqlite3')).default(config.database?.path ?? 'sentinel.db');
        const { createTables } = await import('../db/schema.js');
        createTables(db);

        const agent = createAgent(db, config as Parameters<typeof createAgent>[1], log, {
          onTokenUsage: (usage) => {
            health.sentinel_claude_tokens_total.inc({ type: 'input' }, usage.input_tokens);
            health.sentinel_claude_tokens_total.inc({ type: 'output' }, usage.output_tokens);
            health.sentinel_claude_tokens_total.inc({ type: 'cache_read' }, usage.cache_read_tokens);
            health.sentinel_claude_tokens_total.inc({ type: 'cache_creation' }, usage.cache_creation_tokens);
          },
          onAnalysisComplete: (status) => {
            health.sentinel_claude_requests_total.inc({ status });
          },
        });

        const circuitBreaker = createCircuitBreaker({
          failureThreshold: 3,
          resetTimeoutMs: 60_000,
        });

        const analysisQueue = createAnalysisQueue(db);

        degradedAnalysis = createDegradedAnalysis({
          circuitBreaker,
          analysisQueue,
          analyze: (analysisType) => agent.analyze(analysisType as Parameters<typeof agent.analyze>[0]),
          health,
        });

        pipelineLog.info('intelligence layer initialized with circuit breaker');
      } catch (err) {
        pipelineLog.warn({ err }, 'intelligence layer not available, running without analysis');
      }
    }

    // 4. Create per-site pipelines
    const sites = getEffectiveSites(config);
    for (const site of sites) {
      const sp = createSitePipeline(client, site, updater);
      sitePipelines.push(sp);

      // Start scheduler and WebSocket listener for this site
      sp.scheduler.start();
      sp.wsListener.start();
    }

    pipelineLog.info(
      { sites, metricsPort: metricsServer?.port ?? 0 },
      'pipeline started',
    );
  }

  async function stop(): Promise<void> {
    // Shutdown all site pipelines in reverse order
    for (const sp of sitePipelines) {
      sp.wsListener.stop();
      sp.scheduler.stop();
    }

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
        scheduler: sitePipelines.some(sp => sp.scheduler.running),
        websocket: sitePipelines.some(sp => sp.wsListener.connected),
        metricsPort: metricsServer?.port ?? 0,
      };
    },
  };
}
