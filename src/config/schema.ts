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
  sites: z.array(z.string()).optional(),
  verify_ssl: z.boolean().default(false),
});

export const CollectionIntervalsSchema = z.object({
  fast_ms: z.number().int().positive().default(30000),
  medium_ms: z.number().int().positive().default(120000),
  slow_ms: z.number().int().positive().default(300000),
  rare_ms: z.number().int().positive().default(900000),
});

export const CollectionSchema = z.object({
  intervals: CollectionIntervalsSchema.default({
    fast_ms: 30000,
    medium_ms: 120000,
    slow_ms: 300000,
    rare_ms: 900000,
  }),
  comprehensive_interval_ms: z.number().int().positive().default(900000),
  event_buffer_size: z.number().int().positive().default(1000),
});

export const MetricsSchema = z.object({
  enabled: z.boolean().default(true),
  port: z.number().int().positive().default(9090),
});

export const IntelligenceSchema = z.object({
  enabled: z.boolean().default(true),
  model: z.string().default('claude-haiku-4-20250506'),
  deep_model: z.string().default('claude-sonnet-4-5-20250929'),
  max_turns: z.number().int().positive().default(10),
  analysis_interval_ms: z.number().int().positive().default(900000),
  anomaly_threshold: z.number().positive().default(2.5),
  baseline_min_samples: z.number().int().positive().default(168),
});

export const ApiSchema = z.object({
  enabled: z.boolean().default(true),
  port: z.number().int().positive().default(3000),
  host: z.string().default('127.0.0.1'),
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
  collection: CollectionSchema.default({
    intervals: {
      fast_ms: 30000,
      medium_ms: 120000,
      slow_ms: 300000,
      rare_ms: 900000,
    },
    comprehensive_interval_ms: 900000,
    event_buffer_size: 1000,
  }),
  intelligence: IntelligenceSchema.default({
    enabled: true,
    model: 'claude-haiku-4-20250506',
    deep_model: 'claude-sonnet-4-5-20250929',
    max_turns: 10,
    analysis_interval_ms: 900000,
    anomaly_threshold: 2.5,
    baseline_min_samples: 168,
  }),
  api: ApiSchema.default({
    enabled: true,
    port: 3000,
    host: '127.0.0.1',
  }),
});

export type SentinelConfig = z.infer<typeof SentinelConfigSchema>;

/**
 * Resolve the effective list of UniFi sites to monitor.
 * If `config.unifi.sites` is defined and non-empty, use it.
 * Otherwise fall back to the single `config.unifi.site` value.
 */
export function getEffectiveSites(config: SentinelConfig): string[] {
  if (config.unifi.sites && config.unifi.sites.length > 0) {
    return config.unifi.sites;
  }
  return [config.unifi.site];
}
