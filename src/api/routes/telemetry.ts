import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { TelemetryQuerySchema, TelemetryResponseSchema } from '../schemas.js';

interface RawRow {
  device_mac: string;
  metric: string;
  value: number;
  timestamp: string;
}

interface SummaryRow {
  device_mac: string;
  metric: string;
  avg_value: number;
  min_value: number;
  max_value: number;
  sample_count: number;
  hour?: string;
  day?: string;
}

export async function telemetryRoutes(fastify: FastifyInstance) {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get('/telemetry', {
    schema: {
      querystring: TelemetryQuerySchema,
      response: { 200: TelemetryResponseSchema },
    },
  }, async (request, _reply) => {
    const { start, end, device_mac, metric, resolution } = request.query;

    // Default time range: last 24 hours
    const effectiveEnd = end ?? new Date().toISOString();
    const effectiveStart = start ?? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (resolution === 'raw') {
      conditions.push('timestamp >= ?', 'timestamp <= ?');
      params.push(effectiveStart, effectiveEnd);

      if (device_mac) {
        conditions.push('device_mac = ?');
        params.push(device_mac);
      }
      if (metric) {
        conditions.push('metric = ?');
        params.push(metric);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = app.db
        .prepare(`SELECT device_mac, metric, value, timestamp FROM telemetry_raw ${where} ORDER BY timestamp DESC`)
        .all(...params) as RawRow[];

      return {
        data: rows.map((r) => ({
          device_mac: r.device_mac,
          metric: r.metric,
          value: r.value,
          timestamp: r.timestamp,
        })),
        count: rows.length,
        resolution: 'raw',
      };
    }

    // Hourly or daily
    const table = resolution === 'daily' ? 'telemetry_daily' : 'telemetry_hourly';
    const timeCol = resolution === 'daily' ? 'day' : 'hour';

    conditions.push(`${timeCol} >= ?`, `${timeCol} <= ?`);
    params.push(effectiveStart, effectiveEnd);

    if (device_mac) {
      conditions.push('device_mac = ?');
      params.push(device_mac);
    }
    if (metric) {
      conditions.push('metric = ?');
      params.push(metric);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = app.db
      .prepare(`SELECT device_mac, metric, avg_value, min_value, max_value, sample_count, ${timeCol} FROM ${table} ${where} ORDER BY ${timeCol} DESC`)
      .all(...params) as SummaryRow[];

    return {
      data: rows.map((r) => ({
        device_mac: r.device_mac,
        metric: r.metric,
        avg_value: r.avg_value,
        min_value: r.min_value,
        max_value: r.max_value,
        sample_count: r.sample_count,
        ...(resolution === 'daily' ? { day: r.day } : { hour: r.hour }),
      })),
      count: rows.length,
      resolution,
    };
  });
}
