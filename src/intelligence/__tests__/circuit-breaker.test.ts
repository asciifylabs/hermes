import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createCircuitBreaker } from '../circuit-breaker.js';

describe('circuit-breaker', () => {
  it('starts in closed state and fn executes normally', async () => {
    const cb = createCircuitBreaker();
    const fn = vi.fn().mockResolvedValue('ok');
    const fallback = vi.fn().mockReturnValue('fallback');

    const result = await cb.execute(fn, fallback);

    expect(result).toBe('ok');
    expect(cb.getState()).toBe('closed');
    expect(fn).toHaveBeenCalledOnce();
    expect(fallback).not.toHaveBeenCalled();
  });

  it('transitions to open after 3 consecutive failures', async () => {
    const cb = createCircuitBreaker({ failureThreshold: 3 });
    const fn = vi.fn().mockRejectedValue(new Error('fail'));
    const fallback = vi.fn().mockReturnValue(null);

    await cb.execute(fn, fallback);
    await cb.execute(fn, fallback);
    expect(cb.getState()).toBe('closed');

    await cb.execute(fn, fallback);
    expect(cb.getState()).toBe('open');
    expect(cb.getFailureCount()).toBe(3);
  });

  it('in open state, calls fallback instead of fn', async () => {
    const cb = createCircuitBreaker({ failureThreshold: 1 });
    const fn = vi.fn().mockRejectedValue(new Error('fail'));
    const fallback = vi.fn().mockReturnValue('queued');

    // Trip the circuit
    await cb.execute(fn, fallback);
    expect(cb.getState()).toBe('open');

    // Next call should use fallback, not fn
    fn.mockClear();
    fallback.mockClear();

    const result = await cb.execute(fn, fallback);
    expect(result).toBe('queued');
    expect(fn).not.toHaveBeenCalled();
    expect(fallback).toHaveBeenCalledOnce();
  });

  it('transitions to half-open after resetTimeoutMs elapses', async () => {
    vi.useFakeTimers();
    const cb = createCircuitBreaker({ failureThreshold: 1, resetTimeoutMs: 5000 });
    const fn = vi.fn().mockRejectedValue(new Error('fail'));
    const fallback = vi.fn().mockReturnValue(null);

    await cb.execute(fn, fallback);
    expect(cb.getState()).toBe('open');

    // Advance time past reset timeout
    vi.advanceTimersByTime(5001);

    // Next execute should attempt fn (half-open)
    fn.mockResolvedValue('recovered');
    await cb.execute(fn, fallback);
    // After success in half-open, should be closed
    expect(cb.getState()).toBe('closed');

    vi.useRealTimers();
  });

  it('in half-open, successful call transitions to closed and resets failure count', async () => {
    vi.useFakeTimers();
    const cb = createCircuitBreaker({ failureThreshold: 1, resetTimeoutMs: 1000 });
    const fn = vi.fn().mockRejectedValue(new Error('fail'));
    const fallback = vi.fn().mockReturnValue(null);

    await cb.execute(fn, fallback);
    expect(cb.getState()).toBe('open');

    vi.advanceTimersByTime(1001);

    fn.mockResolvedValue('ok');
    await cb.execute(fn, fallback);

    expect(cb.getState()).toBe('closed');
    expect(cb.getFailureCount()).toBe(0);

    vi.useRealTimers();
  });

  it('in half-open, failed call transitions back to open', async () => {
    vi.useFakeTimers();
    const cb = createCircuitBreaker({ failureThreshold: 1, resetTimeoutMs: 1000 });
    const fn = vi.fn().mockRejectedValue(new Error('fail'));
    const fallback = vi.fn().mockReturnValue(null);

    // Open the circuit
    await cb.execute(fn, fallback);
    expect(cb.getState()).toBe('open');

    // Advance time to half-open
    vi.advanceTimersByTime(1001);

    // Fail again in half-open
    await cb.execute(fn, fallback);
    expect(cb.getState()).toBe('open');

    vi.useRealTimers();
  });

  it('successful calls in closed state do not increment failure count', async () => {
    const cb = createCircuitBreaker();
    const fn = vi.fn().mockResolvedValue('ok');
    const fallback = vi.fn().mockReturnValue(null);

    await cb.execute(fn, fallback);
    await cb.execute(fn, fallback);
    await cb.execute(fn, fallback);

    expect(cb.getFailureCount()).toBe(0);
    expect(cb.getState()).toBe('closed');
  });

  it('single failure does not open circuit (requires threshold of 3)', async () => {
    const cb = createCircuitBreaker({ failureThreshold: 3 });
    const fn = vi.fn().mockRejectedValue(new Error('fail'));
    const fallback = vi.fn().mockReturnValue(null);

    await cb.execute(fn, fallback);

    expect(cb.getState()).toBe('closed');
    expect(cb.getFailureCount()).toBe(1);
  });
});
