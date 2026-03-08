import type { Collector, CollectorResult, MetricUpdate } from './types.js';
import type { UnifiClient } from '../unifi/client.js';
import { DeviceSchema } from './schemas.js';
import { COLLECTION_ENDPOINTS } from './endpoints.js';

interface Logger {
  warn(obj: Record<string, unknown>, msg: string): void;
  debug(obj: Record<string, unknown>, msg: string): void;
}

const nullLogger: Logger = {
  warn() {},
  debug() {},
};

export function createDeviceCollector(logger?: Logger): Collector {
  const log = logger ?? nullLogger;

  return {
    name: 'devices',
    intervalMs: 30_000,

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
            'Failed to parse device, skipping',
          );
          continue;
        }

        const device = parsed.data;
        data.push(device as Record<string, unknown>);

        const labels: Record<string, string> = {
          device_name: device.name ?? device.mac,
          device_mac: device.mac,
          device_type: device.type ?? 'unknown',
          site,
        };

        // Device up/down status
        metrics.push({
          name: 'unifi_device_up',
          labels,
          value: device.state === 1 ? 1 : 0,
        });

        // Device uptime
        metrics.push({
          name: 'unifi_device_uptime_seconds',
          labels,
          value: device.uptime ?? 0,
        });

        // Firmware upgradable
        if (device.upgrade_to_firmware) {
          metrics.push({
            name: 'unifi_device_firmware_upgradable',
            labels,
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
