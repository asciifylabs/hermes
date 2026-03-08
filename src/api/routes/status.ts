import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { StatusResponseSchema } from '../schemas.js';

export async function statusRoutes(fastify: FastifyInstance) {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get('/status', {
    schema: {
      response: { 200: StatusResponseSchema },
    },
  }, async (_request, _reply) => {
    const devices = app.db
      .prepare('SELECT mac, name, type, model, firmware, site, last_seen FROM devices ORDER BY last_seen DESC')
      .all() as Array<{
        mac: string;
        name: string | null;
        type: string | null;
        model: string | null;
        firmware: string | null;
        site: string | null;
        last_seen: string | null;
      }>;

    return {
      devices,
      device_count: devices.length,
      timestamp: new Date().toISOString(),
    };
  });
}
