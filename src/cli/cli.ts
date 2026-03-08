#!/usr/bin/env node

/**
 * Sentinel CLI -- terminal-based access to UniFi Sentinel network intelligence.
 * Acts as a thin API consumer, fetching from the Sentinel REST API.
 */

import { Command } from 'commander';
import { formatStatus, formatRecommendations, formatTelemetry, formatQueryResult } from './formatters.js';

/** Fetch from the Sentinel API with error handling */
async function apiFetch(host: string, path: string, options?: RequestInit): Promise<unknown> {
  const url = `${host}${path}`;
  let response: Response;
  try {
    response = await fetch(url, options);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('ECONNREFUSED') || message.includes('fetch failed') || message.includes('connect')) {
      console.error(`Failed to connect to Sentinel at ${host}`);
      console.error('Is the Sentinel service running?');
    } else {
      console.error(`Network error: ${message}`);
    }
    process.exit(1);
  }

  if (!response.ok) {
    console.error(`API error: ${response.status} ${response.statusText}`);
    process.exit(1);
  }

  return response.json() as Promise<unknown>;
}

export const program = new Command();

program
  .name('sentinel')
  .description('UniFi Sentinel -- network monitoring and intelligence CLI')
  .version('1.0.0')
  .option('--host <url>', 'Sentinel API base URL', 'http://localhost:3000');

program
  .command('status')
  .description('Show current network device overview')
  .action(async () => {
    const host = program.opts().host as string;
    const data = await apiFetch(host, '/api/status');
    formatStatus(data as Parameters<typeof formatStatus>[0]);
  });

program
  .command('recommendations')
  .description('Show active recommendations with severity')
  .option('--severity <level>', 'Filter by severity level')
  .action(async (opts: { severity?: string }) => {
    const host = program.opts().host as string;
    const query = opts.severity ? `?severity=${encodeURIComponent(opts.severity)}` : '';
    const data = await apiFetch(host, `/api/recommendations${query}`);
    formatRecommendations(data as Parameters<typeof formatRecommendations>[0]);
  });

program
  .command('ask <question>')
  .description('Ask a natural language question about your network')
  .option('--type <analysis_type>', 'Analysis type: rf, security, anomaly, capacity, comprehensive')
  .action(async (question: string, opts: { type?: string }) => {
    const host = program.opts().host as string;
    const body: Record<string, string> = { question };
    if (opts.type) body.analysis_type = opts.type;
    const data = await apiFetch(host, '/api/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    formatQueryResult(data as Parameters<typeof formatQueryResult>[0]);
  });

program
  .command('history')
  .description('Show historical telemetry trends')
  .option('--hours <n>', 'Hours of history to fetch', '24')
  .option('--device <mac>', 'Filter by device MAC address')
  .option('--metric <name>', 'Filter by metric name')
  .option('--resolution <res>', 'Resolution: raw, hourly, daily', 'hourly')
  .action(async (opts: { hours: string; device?: string; metric?: string; resolution: string }) => {
    const host = program.opts().host as string;
    const hours = parseInt(opts.hours, 10);
    const start = new Date(Date.now() - hours * 3600000).toISOString();
    const params = new URLSearchParams({ start, resolution: opts.resolution });
    if (opts.device) params.set('device_mac', opts.device);
    if (opts.metric) params.set('metric', opts.metric);
    const data = await apiFetch(host, `/api/telemetry?${params.toString()}`);
    formatTelemetry(data as Parameters<typeof formatTelemetry>[0]);
  });

// Only parse when executed directly (not imported for testing)
const isDirectExecution = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isDirectExecution) {
  program.parse();
}
