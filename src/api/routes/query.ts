import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { QueryRequestSchema, QueryResponseSchema } from '../schemas.js';

const ErrorResponseSchema = z.object({
  error: z.string(),
});

export async function queryRoutes(fastify: FastifyInstance) {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.post('/query', {
    schema: {
      body: QueryRequestSchema,
      response: {
        200: QueryResponseSchema,
        503: ErrorResponseSchema,
      },
    },
  }, async (request, reply) => {
    if (!app.agent) {
      return reply.code(503).send({ error: 'Intelligence agent not configured' });
    }

    const { question, analysis_type } = request.body;

    // Log the question for context (agent currently uses standard analysis prompts)
    app.log.info(`Query received: ${question}`);

    const result = await app.agent.analyze(analysis_type);

    if (!result) {
      return {
        answer: 'Analysis could not be completed. The system may still be in observation mode, collecting baseline data.',
      };
    }

    const answer = result.recommendations.length > 0
      ? `Found ${result.recommendations.length} recommendation(s) from ${result.turns}-turn analysis:\n\n` +
        result.recommendations.map((r) =>
          `[${r.severity.toUpperCase()}] ${r.title}: ${r.detail}`
        ).join('\n\n')
      : 'Analysis complete. No issues or recommendations found at this time.';

    return {
      answer,
      recommendations: result.recommendations.map((r) => ({
        id: 0, // Not yet persisted with ID in this context
        type: r.type,
        severity: r.severity,
        confidence: r.confidence,
        title: r.title,
        detail: r.detail,
        affected_devices: r.affected_devices,
        action_items: r.action_items,
        created_at: result.timestamp,
        acted_on: false,
        resolved_at: null,
      })),
      token_usage: result.token_usage,
    };
  });
}
