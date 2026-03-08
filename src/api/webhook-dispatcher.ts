import { createHmac } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { EventBus } from './event-bus.js';

interface WebhookRow {
  id: number;
  url: string;
  events: string;
  secret: string;
}

export interface WebhookDispatcherOptions {
  /** Injectable fetch for testing */
  fetch?: typeof fetch;
}

/**
 * Create a webhook dispatcher that subscribes to the event bus
 * and fires HTTP POST requests to registered webhooks with HMAC signatures.
 *
 * Returns an unsubscribe function to stop dispatching.
 */
export function createWebhookDispatcher(
  db: Database.Database,
  eventBus: EventBus,
  options?: WebhookDispatcherOptions,
): () => void {
  const doFetch = options?.fetch ?? globalThis.fetch;

  const insertDelivery = db.prepare(`
    INSERT INTO webhook_deliveries (webhook_id, event, payload, status_code, attempts, last_attempt, delivered)
    VALUES (?, ?, ?, ?, 1, ?, ?)
  `);

  const unsubscribe = eventBus.on((data) => {
    // Query active webhooks whose events array includes this event type
    const webhooks = db.prepare(
      "SELECT id, url, events, secret FROM webhooks WHERE active = 1 AND events LIKE ?",
    ).all(`%"${data.type}"%`) as WebhookRow[];

    for (const webhook of webhooks) {
      const body = JSON.stringify({
        event: data.type,
        data: data.payload,
        timestamp: new Date().toISOString(),
      });

      const signature = createHmac('sha256', webhook.secret).update(body).digest('hex');

      doFetch(webhook.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sentinel-Signature': signature,
        },
        body,
        signal: AbortSignal.timeout(10000),
      })
        .then((res) => {
          insertDelivery.run(
            webhook.id,
            data.type,
            body,
            res.status,
            new Date().toISOString(),
            1,
          );
        })
        .catch(() => {
          insertDelivery.run(
            webhook.id,
            data.type,
            body,
            null,
            new Date().toISOString(),
            0,
          );
        });
    }
  });

  return unsubscribe;
}
