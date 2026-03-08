import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  jsonSchemaTransform,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import fastifyStatic from '@fastify/static';
import fastifyCors from '@fastify/cors';
import path from 'node:path';
import type Database from 'better-sqlite3';
import type { Agent } from '../intelligence/agent.js';
import type { SentinelConfig } from '../config/schema.js';
import { statusRoutes } from './routes/status.js';
import { recommendationRoutes } from './routes/recommendations.js';
import { telemetryRoutes } from './routes/telemetry.js';
import { queryRoutes } from './routes/query.js';
import { webhookRoutes } from './routes/webhooks.js';
import { eventRoutes } from './routes/events.js';
import { createEventBus, type EventBus } from './event-bus.js';
import { createWebhookDispatcher } from './webhook-dispatcher.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: Database.Database;
    agent?: Agent;
  }
}

/** Dependencies for the API server factory */
export interface ApiDeps {
  db: Database.Database;
  agent?: Agent;
  eventBus?: EventBus;
  logger?: boolean | object;
  config: SentinelConfig;
}

/**
 * Create and configure the Fastify API server.
 * Does NOT call listen() -- the caller is responsible for starting.
 */
export async function createApiServer(deps: ApiDeps) {
  const app = Fastify({ logger: deps.logger ?? false }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Decorate with dependencies for route access
  app.decorate('db', deps.db);
  if (deps.agent) {
    app.decorate('agent', deps.agent);
  }

  // Event bus for SSE and webhooks
  const eventBus = deps.eventBus ?? createEventBus();
  app.decorate('eventBus', eventBus);

  // Wire webhook dispatcher to event bus
  createWebhookDispatcher(deps.db, eventBus);

  await app.register(fastifyCors, { origin: true });

  await app.register(fastifySwagger, {
    openapi: {
      info: {
        title: 'UniFi Sentinel API',
        description: 'Network monitoring and intelligence API',
        version: '1.0.0',
      },
    },
    transform: jsonSchemaTransform,
  });

  await app.register(fastifySwaggerUi, { routePrefix: '/docs' });

  // Serve static dashboard files
  const dashboardPath = path.join(import.meta.dirname, '..', 'dashboard', 'public');
  await app.register(fastifyStatic, {
    root: dashboardPath,
    prefix: '/',
    decorateReply: false,
  });

  // Register API route plugins
  await app.register(statusRoutes, { prefix: '/api' });
  await app.register(recommendationRoutes, { prefix: '/api' });
  await app.register(telemetryRoutes, { prefix: '/api' });
  await app.register(queryRoutes, { prefix: '/api' });
  await app.register(webhookRoutes, { prefix: '/api' });
  await app.register(eventRoutes, { prefix: '/api' });

  return app;
}
