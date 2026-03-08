import type Database from 'better-sqlite3';
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { createToolHandlers } from './tool-handlers.js';

/**
 * Creates 7 betaZodTool definitions for the Claude intelligence agent.
 * Each tool wraps a SQLite query handler and returns JSON-serialized results.
 * The last tool includes cache_control for prompt caching all tool definitions.
 */
export function createTools(db: Database.Database) {
  const handlers = createToolHandlers(db);

  const queryDevicesTool = betaZodTool({
    name: 'query_devices',
    description:
      'Query the device inventory. Returns device MAC, name, type, model, firmware, and last-seen timestamp. Use to understand network topology and identify specific devices for deeper analysis.',
    inputSchema: z.object({
      type: z
        .string()
        .optional()
        .describe('Filter by device type: uap=access point, usw=switch, ugw=gateway'),
      limit: z.number().default(50).describe('Maximum number of results to return'),
    }),
    run: async (input) => {
      return JSON.stringify(handlers.queryDevices(input));
    },
  });

  const queryRfMetricsTool = betaZodTool({
    name: 'query_rf_metrics',
    description:
      'Query RF environment metrics for access points. Returns channel utilization, satisfaction, tx/rx retries, noise floor, and tx power per AP radio. Optionally includes baseline comparisons showing expected values and standard deviation. Use for RF optimization analysis.',
    inputSchema: z.object({
      device_mac: z.string().optional().describe('Filter by specific AP MAC address'),
      hours_back: z.number().default(1).describe('How many hours of data to retrieve'),
      include_baselines: z
        .boolean()
        .default(false)
        .describe('Include baseline average and stddev for comparison'),
    }),
    run: async (input) => {
      return JSON.stringify(handlers.queryRfMetrics(input));
    },
  });

  const querySecurityDataTool = betaZodTool({
    name: 'query_security_data',
    description:
      'Query security-related data. Returns three datasets: unknown clients (MACs not in managed device inventory), alarm patterns (grouped by category and severity with counts), and network configuration (VLANs and network segments). Use for security posture analysis.',
    inputSchema: z.object({
      hours_back: z.number().default(24).describe('How many hours of data to retrieve'),
    }),
    run: async (input) => {
      return JSON.stringify(handlers.querySecurityData(input));
    },
  });

  const queryCapacityDataTool = betaZodTool({
    name: 'query_capacity_data',
    description:
      'Query capacity and load metrics. Returns AP client counts (average connected clients per AP) and bandwidth trends (average and peak throughput per AP). Use for capacity planning and load balancing analysis.',
    inputSchema: z.object({
      hours_back: z.number().default(24).describe('How many hours of data to retrieve'),
    }),
    run: async (input) => {
      return JSON.stringify(handlers.queryCapacityData(input));
    },
  });

  const queryBaselinesTool = betaZodTool({
    name: 'query_baselines',
    description:
      'Query established baseline profiles. Returns learned normal values (average, standard deviation, sample count) for each device+metric combination by hour of week (0-167). Use to compare current values against historical normal behavior.',
    inputSchema: z.object({
      device_mac: z.string().optional().describe('Filter by device MAC'),
      metric: z.string().optional().describe('Filter by metric name'),
      hour_of_week: z
        .number()
        .optional()
        .describe('Filter by hour of week (0-167, where 0=Sunday midnight UTC)'),
    }),
    run: async (input) => {
      return JSON.stringify(handlers.queryBaselines(input));
    },
  });

  const queryAnomaliesTool = betaZodTool({
    name: 'query_anomalies',
    description:
      'Query detected anomalies. Returns deviations from baselines with expected vs actual values, deviation magnitude, and detection timestamp. Suppressed anomalies are excluded by default. Use to identify current and recent issues.',
    inputSchema: z.object({
      hours_back: z.number().default(24).describe('How many hours of anomaly data to retrieve'),
      include_suppressed: z
        .boolean()
        .default(false)
        .describe('Include anomalies that have been suppressed/acknowledged'),
    }),
    run: async (input) => {
      return JSON.stringify(handlers.queryAnomalies(input));
    },
  });

  const queryTopologyChangesTool = betaZodTool({
    name: 'query_topology_changes',
    description:
      'Query recent network topology changes. Returns device additions, removals, and status changes. Devices are classified as recent (seen within timeframe), stale (not seen recently), or new (no last_seen). Use to detect network infrastructure changes.',
    inputSchema: z.object({
      hours_back: z
        .number()
        .default(24)
        .describe('Timeframe for classifying device recency'),
    }),
    run: async (input) => {
      return JSON.stringify(handlers.queryTopologyChanges(input));
    },
  });

  // Return all tools, with cache_control on the last one for prompt caching
  return [
    queryDevicesTool,
    queryRfMetricsTool,
    querySecurityDataTool,
    queryCapacityDataTool,
    queryBaselinesTool,
    queryAnomaliesTool,
    {
      ...queryTopologyChangesTool,
      cache_control: { type: 'ephemeral' as const },
    },
  ];
}
