import type pino from 'pino';
import type { UnifiClient } from '../unifi/client.js';
import type { Collector, CollectorResult } from '../collectors/types.js';

export interface SchedulerOptions {
  collectors: Collector[];
  client: UnifiClient;
  site: string;
  onResult: (name: string, result: CollectorResult) => void;
  logger?: pino.Logger;
}

export interface Scheduler {
  start(): void;
  stop(): void;
  runAll(): Promise<void>;
  readonly running: boolean;
}

export function createScheduler(opts: SchedulerOptions): Scheduler {
  const { collectors, client, site, onResult, logger } = opts;
  const log = logger?.child({ component: 'scheduler' });

  const timers: ReturnType<typeof setInterval>[] = [];
  let isRunning = false;

  async function runCollector(collector: Collector): Promise<void> {
    try {
      const result = await collector.collect(client, site);
      onResult(collector.name, result);
    } catch (err) {
      log?.error({ err, collector: collector.name }, 'Collector failed');
    }
  }

  function start(): void {
    if (isRunning) return;
    isRunning = true;

    log?.info({ count: collectors.length }, 'Starting scheduler');

    for (const collector of collectors) {
      // Run immediately
      runCollector(collector);

      // Then on interval
      const timer = setInterval(() => {
        runCollector(collector);
      }, collector.intervalMs);

      timers.push(timer);
    }
  }

  function stop(): void {
    for (const timer of timers) {
      clearInterval(timer);
    }
    timers.length = 0;
    isRunning = false;

    log?.info('Scheduler stopped');
  }

  async function runAll(): Promise<void> {
    log?.info('Running all collectors');
    await Promise.allSettled(collectors.map((c) => runCollector(c)));
  }

  return {
    start,
    stop,
    runAll,
    get running() { return isRunning; },
  };
}
