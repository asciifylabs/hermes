import { z } from 'zod';

export const RetentionSchema = z.object({
  raw_days: z.number().int().positive().default(7),
  hourly_days: z.number().int().positive().default(90),
  daily_days: z.number().int().positive().default(365),
});

export const DatabaseSchema = z.object({
  path: z.string().default('./data/sentinel.db'),
  wal_mode: z.boolean().default(true),
  batch_size: z.number().int().positive().default(100),
  flush_interval_ms: z.number().int().positive().default(5000),
  retention: RetentionSchema.default({
    raw_days: 7,
    hourly_days: 90,
    daily_days: 365,
  }),
});

export const LoggingSchema = z.object({
  level: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  pretty: z.boolean().default(false),
});

export const UnifiSchema = z.object({
  host: z.string().default('localhost'),
  port: z.number().int().positive().optional(),
  site: z.string().default('default'),
  verify_ssl: z.boolean().default(false),
});

export const MetricsSchema = z.object({
  enabled: z.boolean().default(true),
  port: z.number().int().positive().default(9090),
});

export const SentinelConfigSchema = z.object({
  unifi: UnifiSchema.default({
    host: 'localhost',
    site: 'default',
    verify_ssl: false,
  }),
  database: DatabaseSchema.default({
    path: './data/sentinel.db',
    wal_mode: true,
    batch_size: 100,
    flush_interval_ms: 5000,
    retention: {
      raw_days: 7,
      hourly_days: 90,
      daily_days: 365,
    },
  }),
  logging: LoggingSchema.default({
    level: 'info',
    pretty: false,
  }),
  metrics: MetricsSchema.default({
    enabled: true,
    port: 9090,
  }),
});

export type SentinelConfig = z.infer<typeof SentinelConfigSchema>;
