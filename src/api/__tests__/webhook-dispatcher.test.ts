import { describe, it, expect, beforeEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { createHmac } from 'node:crypto';
import { createTables } from '../../db/schema.js';
import { createEventBus } from '../event-bus.js';
import { createWebhookDispatcher } from '../webhook-dispatcher.js';

describe('EventBus', () => {
  it('emits events to subscribers', () => {
    const bus = createEventBus();
    const received: unknown[] = [];
    bus.on((data) => received.push(data));

    bus.emit('test', { foo: 'bar' });

    expect(received).toHaveLength(1);
    expect(received[0]).toEqual({ type: 'test', payload: { foo: 'bar' } });
  });

  it('unsubscribe removes listener', () => {
    const bus = createEventBus();
    const received: unknown[] = [];
    const unsub = bus.on((data) => received.push(data));

    bus.emit('first', {});
    unsub();
    bus.emit('second', {});

    expect(received).toHaveLength(1);
  });
});

describe('WebhookDispatcher', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  it('computes correct HMAC-SHA256 signature', async () => {
    const secret = 'test-secret';
    db.prepare(
      "INSERT INTO webhooks (url, events, secret, active, created_at) VALUES (?, ?, ?, 1, ?)",
    ).run('https://example.com/hook', '["recommendation"]', secret, '2026-03-08T10:00:00Z');

    const bus = createEventBus();
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';

    // Mock fetch
    const mockFetch = vi.fn(async (url: string, init: RequestInit) => {
      capturedHeaders = Object.fromEntries(
        Object.entries(init.headers as Record<string, string>),
      );
      capturedBody = init.body as string;
      return new Response('ok', { status: 200 });
    });

    createWebhookDispatcher(db, bus, { fetch: mockFetch as unknown as typeof fetch });

    bus.emit('recommendation', { title: 'Test rec' });

    // Give async handler time to complete
    await new Promise((r) => setTimeout(r, 50));

    expect(mockFetch).toHaveBeenCalledOnce();
    const expectedSig = createHmac('sha256', secret).update(capturedBody).digest('hex');
    expect(capturedHeaders['X-Sentinel-Signature']).toBe(expectedSig);
  });

  it('records delivery attempt in webhook_deliveries table', async () => {
    db.prepare(
      "INSERT INTO webhooks (url, events, secret, active, created_at) VALUES (?, ?, ?, 1, ?)",
    ).run('https://example.com/hook', '["alert"]', 'secret', '2026-03-08T10:00:00Z');

    const bus = createEventBus();
    const mockFetch = vi.fn(async () => new Response('ok', { status: 200 }));

    createWebhookDispatcher(db, bus, { fetch: mockFetch as unknown as typeof fetch });
    bus.emit('alert', { message: 'test' });

    await new Promise((r) => setTimeout(r, 50));

    const delivery = db.prepare('SELECT * FROM webhook_deliveries').get() as Record<string, unknown>;
    expect(delivery).toBeDefined();
    expect(delivery.webhook_id).toBe(1);
    expect(delivery.event).toBe('alert');
    expect(delivery.status_code).toBe(200);
    expect(delivery.delivered).toBe(1);
  });

  it('only fires to webhooks whose events array includes the event type', async () => {
    db.prepare(
      "INSERT INTO webhooks (url, events, secret, active, created_at) VALUES (?, ?, ?, 1, ?)",
    ).run('https://example.com/rec', '["recommendation"]', 's1', '2026-03-08T10:00:00Z');
    db.prepare(
      "INSERT INTO webhooks (url, events, secret, active, created_at) VALUES (?, ?, ?, 1, ?)",
    ).run('https://example.com/alert', '["alert"]', 's2', '2026-03-08T10:00:00Z');

    const bus = createEventBus();
    const mockFetch = vi.fn(async () => new Response('ok', { status: 200 }));

    createWebhookDispatcher(db, bus, { fetch: mockFetch as unknown as typeof fetch });
    bus.emit('recommendation', { title: 'New rec' });

    await new Promise((r) => setTimeout(r, 50));

    // Should only fire to the recommendation webhook, not the alert one
    expect(mockFetch).toHaveBeenCalledOnce();
    expect(mockFetch.mock.calls[0]?.[0]).toBe('https://example.com/rec');
  });

  it('handles fetch failure gracefully and records failed delivery', async () => {
    db.prepare(
      "INSERT INTO webhooks (url, events, secret, active, created_at) VALUES (?, ?, ?, 1, ?)",
    ).run('https://example.com/hook', '["alert"]', 'secret', '2026-03-08T10:00:00Z');

    const bus = createEventBus();
    const mockFetch = vi.fn(async () => {
      throw new Error('Network error');
    });

    createWebhookDispatcher(db, bus, { fetch: mockFetch as unknown as typeof fetch });
    bus.emit('alert', { message: 'test' });

    await new Promise((r) => setTimeout(r, 50));

    const delivery = db.prepare('SELECT * FROM webhook_deliveries').get() as Record<string, unknown>;
    expect(delivery).toBeDefined();
    expect(delivery.delivered).toBe(0);
  });
});
