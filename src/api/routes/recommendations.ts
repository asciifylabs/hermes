import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { RecommendationResponseSchema } from '../schemas.js';

interface RecommendationRow {
  id: number;
  type: string;
  severity: string;
  confidence: number | null;
  title: string;
  detail: string | null;
  affected_devices: string | null;
  created_at: string;
  acted_on: number;
  resolved_at: string | null;
}

export async function recommendationRoutes(fastify: FastifyInstance) {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get('/recommendations', {
    schema: {
      querystring: z.object({
        severity: z.string().optional(),
      }),
      response: { 200: RecommendationResponseSchema },
    },
  }, async (request, _reply) => {
    const { severity } = request.query;

    let query = `SELECT * FROM recommendations WHERE resolved_at IS NULL
      ORDER BY CASE severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, created_at DESC`;
    const params: string[] = [];

    if (severity) {
      query = `SELECT * FROM recommendations WHERE resolved_at IS NULL AND severity = ?
        ORDER BY CASE severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, created_at DESC`;
      params.push(severity);
    }

    const rows = app.db.prepare(query).all(...params) as RecommendationRow[];

    const recommendations = rows.map((row) => ({
      id: row.id,
      type: row.type,
      severity: row.severity,
      confidence: row.confidence,
      title: row.title,
      detail: row.detail,
      affected_devices: row.affected_devices ? JSON.parse(row.affected_devices) as string[] : [],
      action_items: [], // action_items not stored in DB; populated by agent at analysis time
      created_at: row.created_at,
      acted_on: row.acted_on === 1,
      resolved_at: row.resolved_at,
    }));

    return {
      recommendations,
      count: recommendations.length,
    };
  });
}
