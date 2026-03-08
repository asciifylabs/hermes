import type { Collector, CollectorResult, MetricUpdate } from './types.js';
import type { UnifiClient } from '../unifi/client.js';
import { DpiCategorySchema } from './schemas.js';
import { COLLECTION_ENDPOINTS } from './endpoints.js';

interface Logger {
  warn(obj: Record<string, unknown>, msg: string): void;
  debug(obj: Record<string, unknown>, msg: string): void;
}

const nullLogger: Logger = {
  warn() {},
  debug() {},
};

export function createDpiCollector(logger?: Logger): Collector {
  const log = logger ?? nullLogger;

  return {
    name: 'dpi',
    intervalMs: 300_000,

    async collect(client: UnifiClient, site: string): Promise<CollectorResult> {
      const response = await client.post<{ data: unknown[] }>(
        `/api/s/${site}${COLLECTION_ENDPOINTS.siteDpi}`,
        { type: 'by_cat' },
      );

      const rawItems = response.data?.data ?? [];
      const data: Record<string, unknown>[] = [];
      const metrics: MetricUpdate[] = [];

      for (const item of rawItems) {
        const parsed = DpiCategorySchema.safeParse(item);
        if (!parsed.success) {
          log.warn(
            { error: parsed.error.message, item: JSON.stringify(item).slice(0, 200) },
            'Failed to parse DPI category, skipping',
          );
          continue;
        }

        const dpi = parsed.data;
        data.push(dpi as Record<string, unknown>);

        const category = dpi.cat.toString();

        metrics.push({
          name: 'unifi_dpi_rx_bytes',
          labels: { site, category },
          value: dpi.rx_bytes ?? 0,
        });

        metrics.push({
          name: 'unifi_dpi_tx_bytes',
          labels: { site, category },
          value: dpi.tx_bytes ?? 0,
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
