import type { Collector, CollectorResult, MetricUpdate } from './types.js';
import type { UnifiClient } from '../unifi/client.js';
import { RogueApSchema } from './schemas.js';
import { COLLECTION_ENDPOINTS } from './endpoints.js';

interface Logger {
  warn(obj: Record<string, unknown>, msg: string): void;
  debug(obj: Record<string, unknown>, msg: string): void;
}

const nullLogger: Logger = {
  warn() {},
  debug() {},
};

export function createRogueCollector(logger?: Logger): Collector {
  const log = logger ?? nullLogger;

  return {
    name: 'rogue',
    intervalMs: 900_000,

    async collect(client: UnifiClient, site: string): Promise<CollectorResult> {
      const response = await client.get<{ data: unknown[] }>(
        `/api/s/${site}${COLLECTION_ENDPOINTS.rogueAps}?within=24`,
      );

      const rawItems = response.data?.data ?? [];
      const data: Record<string, unknown>[] = [];
      const metrics: MetricUpdate[] = [];

      for (const item of rawItems) {
        const parsed = RogueApSchema.safeParse(item);
        if (!parsed.success) {
          log.warn(
            { error: parsed.error.message, item: JSON.stringify(item).slice(0, 200) },
            'Failed to parse rogue AP, skipping',
          );
          continue;
        }

        const rogue = parsed.data;
        data.push(rogue as Record<string, unknown>);
      }

      // Always emit total count
      metrics.push({
        name: 'unifi_rogue_aps_total',
        labels: { site },
        value: data.length,
      });

      // Per-rogue detection metrics only when rogues exist
      if (data.length > 0) {
        for (const item of data) {
          const rogue = item as Record<string, unknown>;
          metrics.push({
            name: 'unifi_rogue_ap_detected',
            labels: {
              site,
              bssid: (rogue.bssid as string) ?? 'unknown',
              detected_by: (rogue.ap_mac as string) ?? 'unknown',
            },
            value: 1,
          });
        }
      }

      return {
        timestamp: new Date().toISOString(),
        data,
        metrics,
      };
    },
  };
}
