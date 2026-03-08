import { z } from 'zod';

/** Device status response */
export const DeviceSchema = z.object({
  mac: z.string(),
  name: z.string().nullable(),
  type: z.string().nullable(),
  model: z.string().nullable(),
  firmware: z.string().nullable(),
  last_seen: z.string().nullable(),
  site: z.string().nullable(),
});

export const StatusResponseSchema = z.object({
  devices: z.array(DeviceSchema),
  device_count: z.number().int(),
  timestamp: z.string(),
});

/** Recommendation response */
export const RecommendationItemSchema = z.object({
  id: z.number().int(),
  type: z.string(),
  severity: z.string(),
  confidence: z.number().nullable(),
  title: z.string(),
  detail: z.string().nullable(),
  affected_devices: z.array(z.string()),
  action_items: z.array(z.string()),
  created_at: z.string(),
  acted_on: z.boolean(),
  resolved_at: z.string().nullable(),
});

export const RecommendationResponseSchema = z.object({
  recommendations: z.array(RecommendationItemSchema),
  count: z.number().int(),
});

/** Telemetry query params and response */
export const TelemetryQuerySchema = z.object({
  start: z.string().optional(),
  end: z.string().optional(),
  device_mac: z.string().optional(),
  metric: z.string().optional(),
  resolution: z.enum(['raw', 'hourly', 'daily']).default('hourly'),
});

export const TelemetryDataPointSchema = z.object({
  device_mac: z.string(),
  metric: z.string(),
  value: z.number().optional(),
  avg_value: z.number().optional(),
  min_value: z.number().optional(),
  max_value: z.number().optional(),
  sample_count: z.number().int().optional(),
  timestamp: z.string().optional(),
  hour: z.string().optional(),
  day: z.string().optional(),
});

export const TelemetryResponseSchema = z.object({
  data: z.array(TelemetryDataPointSchema),
  count: z.number().int(),
  resolution: z.string(),
});

/** Natural language query */
export const QueryRequestSchema = z.object({
  question: z.string().min(1),
  analysis_type: z.enum(['rf', 'security', 'anomaly', 'capacity', 'comprehensive']).optional(),
});

export const QueryResponseSchema = z.object({
  answer: z.string(),
  recommendations: z.array(RecommendationItemSchema).optional(),
  token_usage: z.object({
    input_tokens: z.number().int(),
    output_tokens: z.number().int(),
    cache_read_tokens: z.number().int(),
    cache_creation_tokens: z.number().int(),
  }).optional(),
});
