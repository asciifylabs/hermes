import type { Collector, CollectorResult, MetricUpdate } from './types.js';
import type { UnifiClient } from '../unifi/client.js';
import { DeviceSchema, RadioTableStatsSchema } from './schemas.js';
import { COLLECTION_ENDPOINTS } from './endpoints.js';

interface Logger {
  warn(obj: Record<string, unknown>, msg: string): void;
  debug(obj: Record<string, unknown>, msg: string): void;
}

const nullLogger: Logger = {
  warn() {},
  debug() {},
};

export function createRfCollector(logger?: Logger): Collector {
  const log = logger ?? nullLogger;

  return {
    name: 'rf',
    intervalMs: 120_000,

    async collect(client: UnifiClient, site: string): Promise<CollectorResult> {
      const response = await client.get<{ data: unknown[] }>(
        `/api/s/${site}${COLLECTION_ENDPOINTS.devices}`,
      );

      const rawItems = response.data?.data ?? [];
      const data: Record<string, unknown>[] = [];
      const metrics: MetricUpdate[] = [];

      for (const item of rawItems) {
        const parsed = DeviceSchema.safeParse(item);
        if (!parsed.success) {
          log.warn(
            { error: parsed.error.message, item: JSON.stringify(item).slice(0, 200) },
            'Failed to parse device for RF, skipping',
          );
          continue;
        }

        const device = parsed.data;

        // Only process APs
        if (device.type !== 'uap') continue;

        const radioStats = device.radio_table_stats;
        if (!radioStats || radioStats.length === 0) continue;

        for (const rawStat of radioStats) {
          const statParsed = RadioTableStatsSchema.safeParse(rawStat);
          if (!statParsed.success) {
            log.warn(
              { error: statParsed.error.message, device_mac: device.mac },
              'Failed to parse radio stats, skipping',
            );
            continue;
          }

          const stat = statParsed.data;

          data.push({
            device_mac: device.mac,
            radio: stat.radio,
            stats: stat,
          });

          const labels: Record<string, string> = {
            device_name: device.name ?? device.mac,
            device_mac: device.mac,
            device_type: 'uap',
            site,
            radio: stat.radio,
          };

          if (stat.cu_total != null) {
            metrics.push({
              name: 'unifi_radio_channel_utilization_ratio',
              labels,
              value: stat.cu_total / 100,
            });
          }

          if (stat.satisfaction != null) {
            metrics.push({
              name: 'unifi_radio_satisfaction_ratio',
              labels,
              value: stat.satisfaction / 100,
            });
          }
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
