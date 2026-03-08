import type { FastifyInstance } from 'fastify';
import type { EventBus } from '../event-bus.js';

declare module 'fastify' {
  interface FastifyInstance {
    eventBus: EventBus;
  }
}

/**
 * SSE endpoint: GET /events
 * Streams real-time events to connected dashboard clients.
 * Uses raw reply streaming (no @fastify/sse dependency).
 */
export async function eventRoutes(app: FastifyInstance) {
  app.get('/events', (req, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    // Send initial comment to establish connection
    reply.raw.write(': connected\n\n');

    const unsubscribe = app.eventBus.on((data) => {
      reply.raw.write(`event: ${data.type}\ndata: ${JSON.stringify(data.payload)}\n\n`);
    });

    req.raw.on('close', () => {
      unsubscribe();
    });
  });
}
