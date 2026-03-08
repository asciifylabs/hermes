import type pino from 'pino';
import { CRITICAL_EVENT_KEYS } from './types.js';
import type { UnifiEvent, EventHandler } from './types.js';

export interface EventRouter {
  on(key: string, handler: EventHandler): void;
  onCritical(handler: EventHandler): void;
  route(event: UnifiEvent): void;
}

export function createEventRouter(logger?: pino.Logger): EventRouter {
  const log = logger?.child({ component: 'event-router' });
  const handlers = new Map<string, EventHandler[]>();

  function on(key: string, handler: EventHandler): void {
    const list = handlers.get(key) ?? [];
    list.push(handler);
    handlers.set(key, list);
  }

  function onCritical(handler: EventHandler): void {
    for (const key of CRITICAL_EVENT_KEYS) {
      on(key, handler);
    }
  }

  function route(event: UnifiEvent): void {
    const list = handlers.get(event.key);
    if (!list) return;

    for (const handler of list) {
      try {
        handler(event);
      } catch (err) {
        log?.error({ err, eventKey: event.key }, 'Event handler threw an error');
      }
    }
  }

  return { on, onCritical, route };
}
