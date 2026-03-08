import { describe, it, expect, beforeEach } from 'vitest';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { webhookRoutes } from '../routes/webhooks.js';

function buildApp(db: Database.Database) {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('db', db);
  app.register(webhookRoutes, { prefix: '/api' });
  return app;
}

describe('Webhook CRUD routes', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  describe('POST /api/webhooks', () => {
    it('creates a webhook registration and returns 201', async () => {
      const app = buildApp(db);
      const res = await app.inject({
        method: 'POST',
        url: '/api/webhooks',
        payload: {
          url: 'https://example.com/hook',
          events: ['recommendation', 'alert'],
        },
      });

      expect(res.statusCode).toBe(201);
      const body = JSON.parse(res.payload);
      expect(body.id).toBeDefined();
      expect(body.url).toBe('https://example.com/hook');
      expect(body.events).toEqual(['recommendation', 'alert']);
      expect(body.created_at).toBeDefined();
      // Secret should NOT be returned
      expect(body.secret).toBeUndefined();
    });

    it('accepts an explicit secret', async () => {
      const app = buildApp(db);
      const res = await app.inject({
        method: 'POST',
        url: '/api/webhooks',
        payload: {
          url: 'https://example.com/hook',
          events: ['recommendation'],
          secret: 'my-custom-secret',
        },
      });

      expect(res.statusCode).toBe(201);
      // Verify secret was stored (query DB directly)
      const row = db.prepare('SELECT secret FROM webhooks WHERE id = ?').get(1) as { secret: string };
      expect(row.secret).toBe('my-custom-secret');
    });

    it('returns 400 when url is missing', async () => {
      const app = buildApp(db);
      const res = await app.inject({
        method: 'POST',
        url: '/api/webhooks',
        payload: { events: ['recommendation'] },
      });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('GET /api/webhooks', () => {
    it('returns empty array when no webhooks exist', async () => {
      const app = buildApp(db);
      const res = await app.inject({ method: 'GET', url: '/api/webhooks' });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.payload);
      expect(body).toEqual([]);
    });

    it('returns webhooks without secrets', async () => {
      db.prepare(
        "INSERT INTO webhooks (url, events, secret, active, created_at) VALUES (?, ?, ?, 1, ?)",
      ).run('https://example.com/hook', '["recommendation"]', 'secret123', '2026-03-08T10:00:00Z');

      const app = buildApp(db);
      const res = await app.inject({ method: 'GET', url: '/api/webhooks' });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.payload);
      expect(body).toHaveLength(1);
      expect(body[0].url).toBe('https://example.com/hook');
      expect(body[0].events).toEqual(['recommendation']);
      expect(body[0].active).toBe(1);
      expect(body[0].secret).toBeUndefined();
    });
  });

  describe('DELETE /api/webhooks/:id', () => {
    it('deletes a webhook and returns 204', async () => {
      db.prepare(
        "INSERT INTO webhooks (url, events, secret, active, created_at) VALUES (?, ?, ?, 1, ?)",
      ).run('https://example.com/hook', '["recommendation"]', 'secret123', '2026-03-08T10:00:00Z');

      const app = buildApp(db);
      const res = await app.inject({ method: 'DELETE', url: '/api/webhooks/1' });

      expect(res.statusCode).toBe(204);

      // Verify it's gone
      const count = db.prepare('SELECT COUNT(*) as cnt FROM webhooks').get() as { cnt: number };
      expect(count.cnt).toBe(0);
    });

    it('returns 404 for non-existent webhook', async () => {
      const app = buildApp(db);
      const res = await app.inject({ method: 'DELETE', url: '/api/webhooks/999' });

      expect(res.statusCode).toBe(404);
    });
  });
});
