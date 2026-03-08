/** Event data passed through the event bus */
export interface EventData {
  type: string;
  payload: unknown;
}

/** Handler function for event bus subscribers */
export type EventHandler = (data: EventData) => void;

/** Internal pub/sub for bridging pipeline events to SSE and webhooks */
export interface EventBus {
  /** Subscribe to all events. Returns an unsubscribe function. */
  on(handler: EventHandler): () => void;
  /** Emit an event to all subscribers */
  emit(type: string, payload: unknown): void;
}

/**
 * Create a simple typed pub/sub event bus.
 * Uses Set<EventHandler> for listeners with O(1) add/delete.
 */
export function createEventBus(): EventBus {
  const listeners = new Set<EventHandler>();

  return {
    on(handler: EventHandler) {
      listeners.add(handler);
      return () => {
        listeners.delete(handler);
      };
    },
    emit(type: string, payload: unknown) {
      for (const listener of listeners) {
        listener({ type, payload });
      }
    },
  };
}
