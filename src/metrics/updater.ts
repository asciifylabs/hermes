import type { Gauge } from 'prom-client';
import type { SentinelMetrics } from './registry.js';
import type { MetricUpdate } from '../collectors/types.js';

export interface MetricsUpdater {
  update(updates: MetricUpdate[]): void;
}

interface Logger {
  warn(msg: string, ...args: unknown[]): void;
}

const nullLogger: Logger = { warn: () => {} };

export function createMetricsUpdater(metrics: SentinelMetrics, logger?: Logger): MetricsUpdater {
  const log = logger ?? nullLogger;

  // Build O(1) lookup map from metric name to gauge
  const gaugeMap = new Map<string, Gauge>();
  for (const [key, gauge] of Object.entries(metrics)) {
    gaugeMap.set(key, gauge as Gauge);
  }

  // Track unknown names to warn only once per name
  const warnedUnknown = new Set<string>();

  return {
    update(updates: MetricUpdate[]): void {
      for (const update of updates) {
        const gauge = gaugeMap.get(update.name);
        if (!gauge) {
          if (!warnedUnknown.has(update.name)) {
            warnedUnknown.add(update.name);
            log.warn(`Unknown metric name: ${update.name}`);
          }
          continue;
        }
        gauge.set(update.labels, update.value);
      }
    },
  };
}
