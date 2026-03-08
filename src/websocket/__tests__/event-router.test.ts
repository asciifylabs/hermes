import { describe, it, expect, vi } from 'vitest';
import { createEventRouter } from '../event-router.js';
import { CRITICAL_EVENT_KEYS, INFORMATIONAL_EVENT_KEYS } from '../types.js';
import type { UnifiEvent } from '../types.js';

function makeEvent(key: string, msg?: string): UnifiEvent {
  return { key, msg, datetime: new Date().toISOString() };
}

describe('EventRouter', () => {
  it('dispatches event to registered handler', () => {
    const router = createEventRouter();
    const handler = vi.fn();

    router.on('EVT_AP_Lost', handler);
    router.route(makeEvent('EVT_AP_Lost', 'AP went down'));

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ key: 'EVT_AP_Lost' }));
  });

  it('does not fire handler for non-matching key', () => {
    const router = createEventRouter();
    const handler = vi.fn();

    router.on('EVT_AP_Lost', handler);
    router.route(makeEvent('EVT_AP_Connected'));

    expect(handler).not.toHaveBeenCalled();
  });

  it('supports multiple handlers per key', () => {
    const router = createEventRouter();
    const handler1 = vi.fn();
    const handler2 = vi.fn();

    router.on('EVT_SW_Lost', handler1);
    router.on('EVT_SW_Lost', handler2);
    router.route(makeEvent('EVT_SW_Lost'));

    expect(handler1).toHaveBeenCalledTimes(1);
    expect(handler2).toHaveBeenCalledTimes(1);
  });

  it('onCritical registers handler for all critical event keys', () => {
    const router = createEventRouter();
    const criticalHandler = vi.fn();

    router.onCritical(criticalHandler);

    for (const key of CRITICAL_EVENT_KEYS) {
      router.route(makeEvent(key));
    }

    expect(criticalHandler).toHaveBeenCalledTimes(CRITICAL_EVENT_KEYS.length);
  });

  it('onCritical does not fire for informational events', () => {
    const router = createEventRouter();
    const criticalHandler = vi.fn();

    router.onCritical(criticalHandler);

    for (const key of INFORMATIONAL_EVENT_KEYS) {
      router.route(makeEvent(key));
    }

    expect(criticalHandler).not.toHaveBeenCalled();
  });

  it('routes critical events to both specific handler and onCritical handler', () => {
    const router = createEventRouter();
    const specificHandler = vi.fn();
    const criticalHandler = vi.fn();

    router.on('EVT_AP_Lost', specificHandler);
    router.onCritical(criticalHandler);
    router.route(makeEvent('EVT_AP_Lost'));

    expect(specificHandler).toHaveBeenCalledTimes(1);
    expect(criticalHandler).toHaveBeenCalledTimes(1);
  });

  it('unknown keys fire no handlers and do not throw', () => {
    const router = createEventRouter();
    const handler = vi.fn();
    router.on('EVT_AP_Lost', handler);

    expect(() => router.route(makeEvent('EVT_UNKNOWN_EVENT'))).not.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });

  it('catches and logs handler errors without blocking other handlers', () => {
    const router = createEventRouter();
    const errorHandler = vi.fn(() => { throw new Error('handler failed'); });
    const goodHandler = vi.fn();

    router.on('EVT_AP_Lost', errorHandler);
    router.on('EVT_AP_Lost', goodHandler);

    expect(() => router.route(makeEvent('EVT_AP_Lost'))).not.toThrow();
    expect(errorHandler).toHaveBeenCalledTimes(1);
    expect(goodHandler).toHaveBeenCalledTimes(1);
  });
});
