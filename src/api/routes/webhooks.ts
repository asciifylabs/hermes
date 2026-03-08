import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const WebhookCreateSchema = z.object({
  url: z.string().url(),
  events: z.array(z.string()).min(1),
  secret: z.string().optional(),
});

interface WebhookRow {
  id: number;
  url: string;
  events: string;
  active: number;
  created_at: string;
}

/**
 * Webhook CRUD routes: POST/GET/DELETE /webhooks
 */
export async function webhookRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  // POST /webhooks - Create a webhook registration
  typed.post('/webhooks', {
    schema: {
      body: WebhookCreateSchema,
    },
  }, async (req, reply) => {
    const { url, events, secret } = req.body;
    const actualSecret = secret ?? randomBytes(32).toString('hex');
    const createdAt = new Date().toISOString();
    const eventsJson = JSON.stringify(events);

    const result = app.db.prepare(
      'INSERT INTO webhooks (url, events, secret, active, created_at) VALUES (?, ?, ?, 1, ?)',
    ).run(url, eventsJson, actualSecret, createdAt);

    return reply.status(201).send({
      id: result.lastInsertRowid,
      url,
      events,
      created_at: createdAt,
    });
  });

  // GET /webhooks - List all active webhooks (without secrets)
  typed.get('/webhooks', async () => {
    const rows = app.db.prepare(
      'SELECT id, url, events, active, created_at FROM webhooks WHERE active = 1',
    ).all() as WebhookRow[];

    return rows.map((row) => ({
      id: row.id,
      url: row.url,
      events: JSON.parse(row.events) as string[],
      active: row.active,
      created_at: row.created_at,
    }));
  });

  // DELETE /webhooks/:id - Remove a webhook registration
  typed.delete('/webhooks/:id', {
    schema: {
      params: z.object({ id: z.coerce.number().int() }),
    },
  }, async (req, reply) => {
    const { id } = req.params;
    const result = app.db.prepare('DELETE FROM webhooks WHERE id = ?').run(id);

    if (result.changes === 0) {
      return reply.status(404).send({ error: 'Webhook not found' });
    }

    return reply.status(204).send();
  });
}
