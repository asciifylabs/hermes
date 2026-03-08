import type { Collector, CollectorResult, MetricUpdate } from './types.js';
import type { UnifiClient } from '../unifi/client.js';
import { ClientSchema } from './schemas.js';
import { COLLECTION_ENDPOINTS } from './endpoints.js';

interface Logger {
  warn(obj: Record<string, unknown>, msg: string): void;
  debug(obj: Record<string, unknown>, msg: string): void;
}

const nullLogger: Logger = {
  warn() {},
  debug() {},
};

export function createClientCollector(logger?: Logger): Collector {
  const log = logger ?? nullLogger;

  return {
    name: 'clients',
    intervalMs: 30_000,

    async collect(client: UnifiClient, site: string): Promise<CollectorResult> {
      const response = await client.get<{ data: unknown[] }>(
        `/api/s/${site}${COLLECTION_ENDPOINTS.clients}`,
      );

      const rawItems = response.data?.data ?? [];
      const data: Record<string, unknown>[] = [];
      const perApCount = new Map<string, number>();

      for (const item of rawItems) {
        const parsed = ClientSchema.safeParse(item);
        if (!parsed.success) {
          log.warn(
            { error: parsed.error.message, item: JSON.stringify(item).slice(0, 200) },
            'Failed to parse client, skipping',
          );
          continue;
        }

        const sta = parsed.data;
        data.push(sta as Record<string, unknown>);

        if (sta.ap_mac) {
          perApCount.set(sta.ap_mac, (perApCount.get(sta.ap_mac) ?? 0) + 1);
        }
      }

      const metrics: MetricUpdate[] = [];

      // Per-AP client counts
      for (const [apMac, count] of perApCount) {
        metrics.push({
          name: 'unifi_clients_total',
          labels: { site, device_name: apMac, device_mac: apMac },
          value: count,
        });
      }

      // Total client count
      metrics.push({
        name: 'unifi_clients_total',
        labels: { site, device_name: 'all', device_mac: 'all' },
        value: data.length,
      });

      return {
        timestamp: new Date().toISOString(),
        data,
        metrics,
      };
    },
  };
}
