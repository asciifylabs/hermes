import type { Collector, CollectorResult, MetricUpdate } from './types.js';
import type { UnifiClient } from '../unifi/client.js';
import { NetworkConfSchema } from './schemas.js';
import { COLLECTION_ENDPOINTS } from './endpoints.js';

interface Logger {
  warn(obj: Record<string, unknown>, msg: string): void;
  debug(obj: Record<string, unknown>, msg: string): void;
}

const nullLogger: Logger = {
  warn() {},
  debug() {},
};

export function createNetworkCollector(logger?: Logger): Collector {
  const log = logger ?? nullLogger;

  return {
    name: 'network',
    intervalMs: 300_000,

    async collect(client: UnifiClient, site: string): Promise<CollectorResult> {
      const response = await client.get<{ data: unknown[] }>(
        `/api/s/${site}${COLLECTION_ENDPOINTS.networkConf}`,
      );

      const rawItems = response.data?.data ?? [];
      const data: Record<string, unknown>[] = [];
      const metrics: MetricUpdate[] = [];

      for (const item of rawItems) {
        const parsed = NetworkConfSchema.safeParse(item);
        if (!parsed.success) {
          log.warn(
            { error: parsed.error.message, item: JSON.stringify(item).slice(0, 200) },
            'Failed to parse network config, skipping',
          );
          continue;
        }

        const network = parsed.data;
        data.push(network as Record<string, unknown>);

        // VLAN configured metric for networks with VLAN enabled
        if (network.vlan_enabled) {
          metrics.push({
            name: 'unifi_network_vlan_configured',
            labels: {
              site,
              network_name: network.name ?? 'unknown',
              vlan_id: network.vlan ?? 'unknown',
            },
            value: 1,
          });
        }
      }

      // Always emit total network count
      metrics.unshift({
        name: 'unifi_networks_total',
        labels: { site },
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
