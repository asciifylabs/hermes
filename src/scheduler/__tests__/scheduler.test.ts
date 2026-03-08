import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createScheduler } from '../scheduler.js';
import type { Collector, CollectorResult } from '../../collectors/types.js';
import type { UnifiClient } from '../../unifi/client.js';

function makeCollector(name: string, intervalMs: number, result?: Partial<CollectorResult>): Collector {
  return {
    name,
    intervalMs,
    collect: vi.fn().mockResolvedValue({
      timestamp: new Date().toISOString(),
      data: [{ test: true }],
      metrics: [],
      ...result,
    }),
  };
}

function makeClient(): UnifiClient {
  return {} as UnifiClient;
}

describe('Scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs collectors immediately on start', async () => {
    const collector = makeCollector('devices', 30000);
    const onResult = vi.fn();

    const scheduler = createScheduler({
      collectors: [collector],
      client: makeClient(),
      site: 'default',
      onResult,
    });

    scheduler.start();

    // Allow promises to settle
    await vi.advanceTimersByTimeAsync(0);

    expect(collector.collect).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('devices', expect.objectContaining({ data: [{ test: true }] }));
  });

  it('fires collectors on their interval', async () => {
    const collector = makeCollector('devices', 5000);
    const onResult = vi.fn();

    const scheduler = createScheduler({
      collectors: [collector],
      client: makeClient(),
      site: 'default',
      onResult,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0); // initial run

    expect(collector.collect).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5000);
    expect(collector.collect).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(5000);
    expect(collector.collect).toHaveBeenCalledTimes(3);

    scheduler.stop();
  });

  it('runs multiple collectors on independent timers', async () => {
    const fast = makeCollector('fast', 1000);
    const slow = makeCollector('slow', 3000);
    const onResult = vi.fn();

    const scheduler = createScheduler({
      collectors: [fast, slow],
      client: makeClient(),
      site: 'default',
      onResult,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0); // initial

    expect(fast.collect).toHaveBeenCalledTimes(1);
    expect(slow.collect).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(fast.collect).toHaveBeenCalledTimes(2);
    expect(slow.collect).toHaveBeenCalledTimes(1); // still 1

    await vi.advanceTimersByTimeAsync(2000); // t=3000
    expect(fast.collect).toHaveBeenCalledTimes(4); // 0, 1000, 2000, 3000
    expect(slow.collect).toHaveBeenCalledTimes(2); // 0, 3000

    scheduler.stop();
  });

  it('catches collector errors and continues', async () => {
    const failing: Collector = {
      name: 'failing',
      intervalMs: 1000,
      collect: vi.fn().mockRejectedValue(new Error('API down')),
    };
    const working = makeCollector('working', 1000);
    const onResult = vi.fn();

    const scheduler = createScheduler({
      collectors: [failing, working],
      client: makeClient(),
      site: 'default',
      onResult,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);

    // working should still succeed
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('working', expect.anything());

    // Advance another interval - both should try again
    await vi.advanceTimersByTimeAsync(1000);
    expect(failing.collect).toHaveBeenCalledTimes(2);
    expect(working.collect).toHaveBeenCalledTimes(2);

    scheduler.stop();
  });

  it('stop() clears all intervals', async () => {
    const collector = makeCollector('devices', 1000);
    const onResult = vi.fn();

    const scheduler = createScheduler({
      collectors: [collector],
      client: makeClient(),
      site: 'default',
      onResult,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(collector.collect).toHaveBeenCalledTimes(1);

    scheduler.stop();

    await vi.advanceTimersByTimeAsync(5000);
    expect(collector.collect).toHaveBeenCalledTimes(1); // no more calls
  });

  it('runAll() runs all collectors once', async () => {
    const c1 = makeCollector('c1', 60000);
    const c2 = makeCollector('c2', 60000);
    const onResult = vi.fn();

    const scheduler = createScheduler({
      collectors: [c1, c2],
      client: makeClient(),
      site: 'default',
      onResult,
    });

    await scheduler.runAll();

    expect(c1.collect).toHaveBeenCalledTimes(1);
    expect(c2.collect).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledTimes(2);
  });

  it('tracks running state', async () => {
    const collector = makeCollector('devices', 30000);

    const scheduler = createScheduler({
      collectors: [collector],
      client: makeClient(),
      site: 'default',
      onResult: vi.fn(),
    });

    expect(scheduler.running).toBe(false);
    scheduler.start();
    expect(scheduler.running).toBe(true);
    scheduler.stop();
    expect(scheduler.running).toBe(false);
  });
});
