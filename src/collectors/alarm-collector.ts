import type { Collector, CollectorResult, MetricUpdate } from './types.js';
import type { UnifiClient } from '../unifi/client.js';
import { AlarmSchema } from './schemas.js';
import { COLLECTION_ENDPOINTS } from './endpoints.js';

interface Logger {
  warn(obj: Record<string, unknown>, msg: string): void;
  debug(obj: Record<string, unknown>, msg: string): void;
}

const nullLogger: Logger = {
  warn() {},
  debug() {},
};

export function createAlarmCollector(logger?: Logger): Collector {
  const log = logger ?? nullLogger;

  return {
    name: 'alarms',
    intervalMs: 300_000,

    async collect(client: UnifiClient, site: string): Promise<CollectorResult> {
      const response = await client.get<{ data: unknown[] }>(
        `/api/s/${site}${COLLECTION_ENDPOINTS.alarms}`,
      );

      const rawItems = response.data?.data ?? [];
      const data: Record<string, unknown>[] = [];
      const metrics: MetricUpdate[] = [];

      // Group alarms by category+severity for metric aggregation
      const categoryGroups = new Map<string, { count: number; severity: string }>();

      for (const item of rawItems) {
        const parsed = AlarmSchema.safeParse(item);
        if (!parsed.success) {
          log.warn(
            { error: parsed.error.message, item: JSON.stringify(item).slice(0, 200) },
            'Failed to parse alarm, skipping',
          );
          continue;
        }

        const alarm = parsed.data;
        data.push(alarm as Record<string, unknown>);

        const category = alarm.catname ?? 'unknown';
        const severity = alarm.inner_alert_severity ?? 'unknown';
        const key = `${category}::${severity}`;

        const existing = categoryGroups.get(key);
        if (existing) {
          existing.count++;
        } else {
          categoryGroups.set(key, { count: 1, severity });
        }
      }

      for (const [key, group] of categoryGroups) {
        const category = key.split('::')[0];
        metrics.push({
          name: 'unifi_alerts_total',
          labels: { site, category, severity: group.severity },
          value: group.count,
        });
      }

      return {
        timestamp: new Date().toISOString(),
        data,
        metrics,
      };
    },
  };
}
