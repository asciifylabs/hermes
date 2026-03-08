import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

// Modules under test - will be implemented after tests
import { loadConfig, getCredentials } from '../loader.js';
import { SentinelConfigSchema } from '../schema.js';

describe('loadConfig', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = join(tmpdir(), `sentinel-test-${randomUUID()}`);
    mkdirSync(tempDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('returns valid SentinelConfig with all defaults when file does not exist', () => {
    const config = loadConfig(join(tempDir, 'nonexistent.yaml'));

    expect(config.database.path).toBe('./data/sentinel.db');
    expect(config.database.wal_mode).toBe(true);
    expect(config.database.batch_size).toBe(100);
    expect(config.database.flush_interval_ms).toBe(5000);
    expect(config.database.retention.raw_days).toBe(7);
    expect(config.database.retention.hourly_days).toBe(90);
    expect(config.database.retention.daily_days).toBe(365);
    expect(config.logging.level).toBe('info');
    expect(config.logging.pretty).toBe(false);
    expect(config.unifi.site).toBe('default');
    expect(config.unifi.verify_ssl).toBe(false);
  });

  it('merges file values over defaults', () => {
    const yamlContent = `
unifi:
  host: 192.168.1.1
  site: mysite
database:
  path: /custom/path.db
  batch_size: 200
logging:
  level: debug
`;
    const configPath = join(tempDir, 'valid.yaml');
    writeFileSync(configPath, yamlContent);

    const config = loadConfig(configPath);

    // Overridden values
    expect(config.unifi.host).toBe('192.168.1.1');
    expect(config.unifi.site).toBe('mysite');
    expect(config.database.path).toBe('/custom/path.db');
    expect(config.database.batch_size).toBe(200);
    expect(config.logging.level).toBe('debug');

    // Defaults still applied for non-overridden values
    expect(config.database.wal_mode).toBe(true);
    expect(config.database.flush_interval_ms).toBe(5000);
    expect(config.database.retention.raw_days).toBe(7);
    expect(config.logging.pretty).toBe(false);
    expect(config.unifi.verify_ssl).toBe(false);
  });

  it('throws ZodError with clear field paths for invalid values', () => {
    const yamlContent = `
unifi:
  host: test
  port: -1
logging:
  level: superverbose
`;
    const configPath = join(tempDir, 'invalid.yaml');
    writeFileSync(configPath, yamlContent);

    expect(() => loadConfig(configPath)).toThrow();

    try {
      loadConfig(configPath);
    } catch (error: any) {
      expect(error.constructor.name).toBe('ZodError');
    }
  });

  it('fills remaining fields from defaults when partial YAML provided', () => {
    const yamlContent = `
unifi:
  host: 10.0.0.1
`;
    const configPath = join(tempDir, 'partial.yaml');
    writeFileSync(configPath, yamlContent);

    const config = loadConfig(configPath);

    expect(config.unifi.host).toBe('10.0.0.1');
    expect(config.unifi.site).toBe('default');
    expect(config.database.path).toBe('./data/sentinel.db');
    expect(config.database.retention.raw_days).toBe(7);
    expect(config.logging.level).toBe('info');
  });

  it('applies all schema defaults correctly', () => {
    const config = loadConfig(join(tempDir, 'nonexistent.yaml'));

    // All defaults from behavior spec
    expect(config.database.path).toBe('./data/sentinel.db');
    expect(config.database.wal_mode).toBe(true);
    expect(config.database.batch_size).toBe(100);
    expect(config.database.flush_interval_ms).toBe(5000);
    expect(config.database.retention.raw_days).toBe(7);
    expect(config.database.retention.hourly_days).toBe(90);
    expect(config.database.retention.daily_days).toBe(365);
    expect(config.logging.level).toBe('info');
    expect(config.logging.pretty).toBe(false);
    expect(config.unifi.site).toBe('default');
    expect(config.unifi.verify_ssl).toBe(false);
  });

  it('applies metrics config defaults correctly', () => {
    const config = loadConfig(join(tempDir, 'nonexistent.yaml'));

    expect(config.metrics.enabled).toBe(true);
    expect(config.metrics.port).toBe(9090);
  });

  it('applies collection interval config defaults correctly', () => {
    const config = loadConfig(join(tempDir, 'nonexistent.yaml'));

    expect(config.collection.intervals.fast_ms).toBe(30000);
    expect(config.collection.intervals.medium_ms).toBe(120000);
    expect(config.collection.intervals.slow_ms).toBe(300000);
    expect(config.collection.intervals.rare_ms).toBe(900000);
    expect(config.collection.comprehensive_interval_ms).toBe(900000);
    expect(config.collection.event_buffer_size).toBe(1000);
  });

  it('allows overriding metrics and collection config', () => {
    const yamlContent = `
metrics:
  port: 8080
  enabled: false
collection:
  intervals:
    fast_ms: 15000
  event_buffer_size: 500
`;
    const configPath = join(tempDir, 'custom.yaml');
    writeFileSync(configPath, yamlContent);

    const config = loadConfig(configPath);

    expect(config.metrics.port).toBe(8080);
    expect(config.metrics.enabled).toBe(false);
    expect(config.collection.intervals.fast_ms).toBe(15000);
    // Non-overridden intervals keep defaults
    expect(config.collection.intervals.medium_ms).toBe(120000);
    expect(config.collection.event_buffer_size).toBe(500);
  });
});

describe('getCredentials', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('returns username and password when env vars are set', () => {
    process.env.UNIFI_USERNAME = 'admin';
    process.env.UNIFI_PASSWORD = 'secret123';

    const creds = getCredentials();

    expect(creds.username).toBe('admin');
    expect(creds.password).toBe('secret123');
  });

  it('throws Error with message containing UNIFI_USERNAME when env vars missing', () => {
    delete process.env.UNIFI_USERNAME;
    delete process.env.UNIFI_PASSWORD;

    expect(() => getCredentials()).toThrow('UNIFI_USERNAME');
  });

  it('throws when only UNIFI_USERNAME is set', () => {
    process.env.UNIFI_USERNAME = 'admin';
    delete process.env.UNIFI_PASSWORD;

    expect(() => getCredentials()).toThrow();
  });

  it('throws when only UNIFI_PASSWORD is set', () => {
    delete process.env.UNIFI_USERNAME;
    process.env.UNIFI_PASSWORD = 'secret';

    expect(() => getCredentials()).toThrow();
  });
});
