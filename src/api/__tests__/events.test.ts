import { describe, it, expect, beforeEach } from 'vitest';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { createEventBus } from '../event-bus.js';
import { eventRoutes } from '../routes/events.js';

function buildApp(db: Database.Database, eventBus = createEventBus()) {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('db', db);
  app.decorate('eventBus', eventBus);
  app.register(eventRoutes, { prefix: '/api' });
  return app;
}

describe('GET /api/events (SSE)', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  it('returns 200 with text/event-stream Content-Type', async () => {
    const app = buildApp(db);

    // Use inject with a custom onResponse to handle streaming
    const res = await app.inject({
      method: 'GET',
      url: '/api/events',
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/event-stream');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['connection']).toBe('keep-alive');
  });

  it('includes initial connection comment in response', async () => {
    const app = buildApp(db);

    const res = await app.inject({
      method: 'GET',
      url: '/api/events',
    });

    expect(res.payload).toContain(': connected');
  });

  it('streams SSE-formatted events when event bus emits', async () => {
    const bus = createEventBus();
    const app = buildApp(db, bus);

    // Emit an event before the response is collected (for inject-based testing)
    // Since inject collects the full response, we schedule the emit during handler execution
    const originalEmit = bus.emit.bind(bus);
    let emitted = false;
    const patchedBus = {
      ...bus,
      on: (handler: (data: { type: string; payload: unknown }) => void) => {
        const unsub = bus.on((data) => {
          handler(data);
        });
        // Emit after subscription is established
        if (!emitted) {
          emitted = true;
          setTimeout(() => originalEmit('recommendation', { title: 'Test' }), 10);
        }
        return unsub;
      },
      emit: originalEmit,
    };

    const app2 = Fastify().withTypeProvider<ZodTypeProvider>();
    app2.setValidatorCompiler(validatorCompiler);
    app2.setSerializerCompiler(serializerCompiler);
    app2.decorate('db', db);
    app2.decorate('eventBus', patchedBus);
    app2.register(eventRoutes, { prefix: '/api' });

    const res = await app2.inject({
      method: 'GET',
      url: '/api/events',
    });

    // The response should contain SSE-formatted event
    expect(res.payload).toContain('event: recommendation');
    expect(res.payload).toContain('data: {"title":"Test"}');
  });
});
