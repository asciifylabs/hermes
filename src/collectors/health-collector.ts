import type { Collector, CollectorResult, MetricUpdate } from './types.js';
import type { UnifiClient } from '../unifi/client.js';
import { HealthSubsystemSchema, SysinfoSchema } from './schemas.js';
import { COLLECTION_ENDPOINTS } from './endpoints.js';

interface Logger {
  warn(obj: Record<string, unknown>, msg: string): void;
  debug(obj: Record<string, unknown>, msg: string): void;
}

const nullLogger: Logger = {
  warn() {},
  debug() {},
};

export function createHealthCollector(logger?: Logger): Collector {
  const log = logger ?? nullLogger;

  return {
    name: 'health',
    intervalMs: 120_000,

    async collect(client: UnifiClient, site: string): Promise<CollectorResult> {
      const [healthResponse, sysinfoResponse] = await Promise.all([
        client.get<{ data: unknown[] }>(`/api/s/${site}${COLLECTION_ENDPOINTS.health}`),
        client.get<{ data: unknown[] }>(`/api/s/${site}${COLLECTION_ENDPOINTS.sysinfo}`),
      ]);

      const healthItems = healthResponse.data?.data ?? [];
      const sysinfoItems = sysinfoResponse.data?.data ?? [];

      const data: Record<string, unknown>[] = [];
      const metrics: MetricUpdate[] = [];

      // Process health subsystems
      for (const item of healthItems) {
        const parsed = HealthSubsystemSchema.safeParse(item);
        if (!parsed.success) {
          log.warn(
            { error: parsed.error.message, item: JSON.stringify(item).slice(0, 200) },
            'Failed to parse health subsystem, skipping',
          );
          continue;
        }

        const subsystem = parsed.data;
        data.push(subsystem as Record<string, unknown>);

        const labels = { site, subsystem: subsystem.subsystem };

        // Subsystem status (1=ok, 0=not ok)
        metrics.push({
          name: 'unifi_subsystem_status',
          labels,
          value: subsystem.status === 'ok' ? 1 : 0,
        });

        // Client count per subsystem
        metrics.push({
          name: 'unifi_subsystem_clients',
          labels,
          value: subsystem.num_sta ?? 0,
        });
      }

      // Process sysinfo for uptime
      for (const item of sysinfoItems) {
        const parsed = SysinfoSchema.safeParse(item);
        if (!parsed.success) {
          log.warn(
            { error: parsed.error.message, item: JSON.stringify(item).slice(0, 200) },
            'Failed to parse sysinfo, skipping',
          );
          continue;
        }

        const sysinfo = parsed.data;

        if (sysinfo.uptime !== undefined) {
          metrics.push({
            name: 'unifi_site_uptime_seconds',
            labels: { site },
            value: sysinfo.uptime,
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
