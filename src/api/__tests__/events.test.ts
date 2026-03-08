import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import Database from 'better-sqlite3';
import http from 'node:http';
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
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  it('returns 200 with text/event-stream Content-Type and initial comment', async () => {
    const bus = createEventBus();
    app = buildApp(db, bus);
    await app.listen({ port: 0 });
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const chunks: string[] = [];

    await new Promise<void>((resolve, reject) => {
      const req = http.get(`http://127.0.0.1:${port}/api/events`, (res) => {
        expect(res.statusCode).toBe(200);
        expect(res.headers['content-type']).toBe('text/event-stream');
        expect(res.headers['cache-control']).toBe('no-cache');

        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          chunks.push(chunk);
          // After receiving initial comment, close
          if (chunks.join('').includes(': connected')) {
            req.destroy();
            resolve();
          }
        });
        res.on('error', () => resolve()); // destroyed socket
      });
      req.on('error', () => resolve());
      setTimeout(() => reject(new Error('Timeout')), 3000);
    });

    expect(chunks.join('')).toContain(': connected');
  });

  it('streams SSE-formatted events when event bus emits', async () => {
    const bus = createEventBus();
    app = buildApp(db, bus);
    await app.listen({ port: 0 });
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const chunks: string[] = [];

    await new Promise<void>((resolve, reject) => {
      const req = http.get(`http://127.0.0.1:${port}/api/events`, (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          chunks.push(chunk);
          // After receiving connected comment, emit an event
          if (chunks.join('').includes(': connected') && !chunks.join('').includes('event:')) {
            bus.emit('recommendation', { title: 'Channel change on AP-1' });
          }
          // After receiving the SSE event, close
          if (chunks.join('').includes('event: recommendation')) {
            req.destroy();
            resolve();
          }
        });
        res.on('error', () => resolve());
      });
      req.on('error', () => resolve());
      setTimeout(() => reject(new Error('Timeout')), 3000);
    });

    const full = chunks.join('');
    expect(full).toContain('event: recommendation');
    expect(full).toContain('data: {"title":"Channel change on AP-1"}');
  });

  it('client disconnect removes the subscriber from event bus', async () => {
    const bus = createEventBus();
    app = buildApp(db, bus);
    await app.listen({ port: 0 });
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    // Track subscriber count via a wrapper
    let subscriberCount = 0;
    const originalOn = bus.on.bind(bus);
    bus.on = (handler) => {
      subscriberCount++;
      const unsub = originalOn(handler);
      return () => {
        subscriberCount--;
        unsub();
      };
    };

    await new Promise<void>((resolve, reject) => {
      const req = http.get(`http://127.0.0.1:${port}/api/events`, (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          if (chunk.includes(': connected')) {
            expect(subscriberCount).toBe(1);
            req.destroy();
          }
        });
        res.on('error', () => {});
      });
      req.on('error', () => {});
      req.on('close', () => {
        // Give server time to process the close event
        setTimeout(() => {
          expect(subscriberCount).toBe(0);
          resolve();
        }, 50);
      });
      setTimeout(() => reject(new Error('Timeout')), 3000);
    });
  });
});
