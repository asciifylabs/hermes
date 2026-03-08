import { describe, it, expect, beforeEach } from 'vitest';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { telemetryRoutes } from '../routes/telemetry.js';

function buildApp(db: Database.Database) {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('db', db);
  app.register(telemetryRoutes, { prefix: '/api' });
  return app;
}

describe('GET /api/telemetry', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    createTables(db);
  });

  it('returns hourly data by default', async () => {
    db.prepare(
      'INSERT INTO telemetry_hourly (device_mac, metric, hour, avg_value, min_value, max_value, sample_count) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('AA:BB:CC:DD:EE:FF', 'cpu_usage', new Date().toISOString().slice(0, 13) + ':00:00Z', 45.5, 20.0, 80.0, 60);

    const app = buildApp(db);
    const res = await app.inject({ method: 'GET', url: '/api/telemetry' });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.resolution).toBe('hourly');
    expect(body.count).toBeGreaterThanOrEqual(1);
    expect(body.data[0].device_mac).toBe('AA:BB:CC:DD:EE:FF');
    expect(body.data[0].avg_value).toBe(45.5);
  });

  it('returns raw data with resolution=raw', async () => {
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO telemetry_raw (device_mac, metric, value, timestamp) VALUES (?, ?, ?, ?)',
    ).run('AA:BB:CC:DD:EE:FF', 'signal_strength', -65, now);

    const app = buildApp(db);
    const start = new Date(Date.now() - 3600000).toISOString();
    const end = new Date(Date.now() + 3600000).toISOString();
    const res = await app.inject({
      method: 'GET',
      url: `/api/telemetry?resolution=raw&start=${start}&end=${end}`,
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.resolution).toBe('raw');
    expect(body.count).toBe(1);
    expect(body.data[0].value).toBe(-65);
  });

  it('filters by device_mac', async () => {
    db.prepare(
      'INSERT INTO telemetry_hourly (device_mac, metric, hour, avg_value, min_value, max_value, sample_count) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('AA:BB:CC:DD:EE:FF', 'cpu_usage', new Date().toISOString().slice(0, 13) + ':00:00Z', 45.5, 20.0, 80.0, 60);

    db.prepare(
      'INSERT INTO telemetry_hourly (device_mac, metric, hour, avg_value, min_value, max_value, sample_count) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('11:22:33:44:55:66', 'cpu_usage', new Date().toISOString().slice(0, 13) + ':00:00Z', 30.0, 10.0, 50.0, 60);

    const app = buildApp(db);
    const res = await app.inject({
      method: 'GET',
      url: '/api/telemetry?device_mac=AA:BB:CC:DD:EE:FF',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.count).toBe(1);
    expect(body.data[0].device_mac).toBe('AA:BB:CC:DD:EE:FF');
  });

  it('returns empty data when no telemetry matches', async () => {
    const app = buildApp(db);
    const res = await app.inject({ method: 'GET', url: '/api/telemetry' });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.data).toEqual([]);
    expect(body.count).toBe(0);
  });
});
