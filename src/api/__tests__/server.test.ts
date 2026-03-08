import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { createApiServer } from '../server.js';
import { SentinelConfigSchema } from '../../config/schema.js';

describe('API Server', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  it('GET /docs returns 200 (Swagger UI)', async () => {
    const config = SentinelConfigSchema.parse({});
    const app = await createApiServer({ db, config });
    await app.ready();

    const res = await app.inject({ method: 'GET', url: '/docs' });
    // Swagger UI redirects to /docs/ or returns 200 with HTML
    expect([200, 302]).toContain(res.statusCode);
  });

  it('POST /api/query without agent returns 503', async () => {
    const config = SentinelConfigSchema.parse({});
    const app = await createApiServer({ db, config });
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/api/query',
      payload: { question: 'Why is my AP slow?' },
    });

    expect(res.statusCode).toBe(503);
    const body = JSON.parse(res.payload);
    expect(body.error).toContain('not configured');
  });

  it('POST /api/query without question field returns 400', async () => {
    const config = SentinelConfigSchema.parse({});
    const app = await createApiServer({ db, config });
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/api/query',
      payload: {},
    });

    expect(res.statusCode).toBe(400);
  });
});
