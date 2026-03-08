import { describe, it, expect, beforeEach } from 'vitest';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { statusRoutes } from '../routes/status.js';

function buildApp(db: Database.Database) {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('db', db);
  app.register(statusRoutes, { prefix: '/api' });
  return app;
}

describe('GET /api/status', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  it('returns empty devices array when no devices exist', async () => {
    const app = buildApp(db);
    const res = await app.inject({ method: 'GET', url: '/api/status' });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.devices).toEqual([]);
    expect(body.device_count).toBe(0);
    expect(body.timestamp).toBeDefined();
  });

  it('returns devices from the database', async () => {
    db.prepare(
      'INSERT INTO devices (mac, name, type, model, firmware, site, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('AA:BB:CC:DD:EE:FF', 'Living Room AP', 'uap', 'U6-Pro', '6.5.28', 'default', '2026-03-08T10:00:00Z');

    db.prepare(
      'INSERT INTO devices (mac, name, type, model, firmware, site, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('11:22:33:44:55:66', 'Office AP', 'uap', 'U6-LR', '6.5.28', 'default', '2026-03-08T09:00:00Z');

    const app = buildApp(db);
    const res = await app.inject({ method: 'GET', url: '/api/status' });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.device_count).toBe(2);
    expect(body.devices).toHaveLength(2);
    // Ordered by last_seen DESC
    expect(body.devices[0].mac).toBe('AA:BB:CC:DD:EE:FF');
    expect(body.devices[0].name).toBe('Living Room AP');
    expect(body.devices[1].mac).toBe('11:22:33:44:55:66');
  });
});
