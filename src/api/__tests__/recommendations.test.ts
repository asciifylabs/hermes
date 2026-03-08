import { describe, it, expect, beforeEach } from 'vitest';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { recommendationRoutes } from '../routes/recommendations.js';

function buildApp(db: Database.Database) {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('db', db);
  app.register(recommendationRoutes, { prefix: '/api' });
  return app;
}

describe('GET /api/recommendations', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  it('returns empty array when no recommendations exist', async () => {
    const app = buildApp(db);
    const res = await app.inject({ method: 'GET', url: '/api/recommendations' });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.recommendations).toEqual([]);
    expect(body.count).toBe(0);
  });

  it('returns active (unresolved) recommendations sorted by severity', async () => {
    const stmt = db.prepare(
      'INSERT INTO recommendations (type, severity, confidence, title, detail, affected_devices, created_at, acted_on, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    stmt.run('rf', 'warning', 0.8, 'High interference on channel 6', 'Switch to channel 11', '["AA:BB:CC:DD:EE:FF"]', '2026-03-08T10:00:00Z', 0, null);
    stmt.run('security', 'critical', 0.95, 'Unknown devices detected', 'Review access control', '["11:22:33:44:55:66"]', '2026-03-08T09:00:00Z', 0, null);
    stmt.run('rf', 'info', 0.5, 'Resolved issue', 'Was fixed', '[]', '2026-03-08T08:00:00Z', 0, '2026-03-08T08:30:00Z');

    const app = buildApp(db);
    const res = await app.inject({ method: 'GET', url: '/api/recommendations' });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.count).toBe(2); // Resolved one excluded
    expect(body.recommendations[0].severity).toBe('critical');
    expect(body.recommendations[1].severity).toBe('warning');
    expect(body.recommendations[0].affected_devices).toEqual(['11:22:33:44:55:66']);
  });

  it('filters by severity query param', async () => {
    const stmt = db.prepare(
      'INSERT INTO recommendations (type, severity, confidence, title, detail, affected_devices, created_at, acted_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    stmt.run('rf', 'warning', 0.8, 'Warning rec', 'Detail', '[]', '2026-03-08T10:00:00Z', 0);
    stmt.run('security', 'critical', 0.95, 'Critical rec', 'Detail', '[]', '2026-03-08T09:00:00Z', 0);

    const app = buildApp(db);
    const res = await app.inject({ method: 'GET', url: '/api/recommendations?severity=critical' });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.count).toBe(1);
    expect(body.recommendations[0].title).toBe('Critical rec');
  });
});
