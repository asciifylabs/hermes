import type { UnifiClient } from '../unifi/client.js';

export interface MetricUpdate {
  name: string;
  labels: Record<string, string>;
  value: number;
}

export interface CollectorResult {
  timestamp: string;
  data: Record<string, unknown>[];
  metrics: MetricUpdate[];
}

export interface Collector {
  readonly name: string;
  readonly intervalMs: number;
  collect(client: UnifiClient, site: string): Promise<CollectorResult>;
}
