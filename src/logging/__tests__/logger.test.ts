import { describe, it, expect } from 'vitest';
import { Writable } from 'node:stream';
import { createLogger } from '../logger.js';

function collectLogs(logger: ReturnType<typeof createLogger>, fn: (l: ReturnType<typeof createLogger>) => void): string[] {
  // For JSON loggers, we can use pino's destination
  // We need to create the logger with a custom destination
  return []; // placeholder - real collection happens per test
}

describe('createLogger', () => {
  it('returns a pino logger at the specified level with JSON output', () => {
    const chunks: string[] = [];
    const dest = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });

    const logger = createLogger('info', false, dest);
    logger.info({ msg: 'test message' });
    logger.flush();

    expect(chunks.length).toBeGreaterThan(0);
    const parsed = JSON.parse(chunks[0]);
    expect(parsed.level).toBe(30); // pino info level = 30
  });

  it('redacts sensitive fields: password, credentials, cookie, csrf_token', () => {
    const chunks: string[] = [];
    const dest = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });

    const logger = createLogger('info', false, dest);
    logger.info({
      password: 'secret123',
      credentials: 'admin:pass',
      cookie: 'session=abc',
      csrf_token: 'tok123',
      safe_field: 'visible',
    });
    logger.flush();

    expect(chunks.length).toBeGreaterThan(0);
    const parsed = JSON.parse(chunks[0]);
    expect(parsed.password).toBe('[Redacted]');
    expect(parsed.credentials).toBe('[Redacted]');
    expect(parsed.cookie).toBe('[Redacted]');
    expect(parsed.csrf_token).toBe('[Redacted]');
    expect(parsed.safe_field).toBe('visible');
  });

  it('creates child logger with component field in output', () => {
    const chunks: string[] = [];
    const dest = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });

    const logger = createLogger('info', false, dest);
    const child = logger.child({ component: 'test' });
    child.info('hello from child');
    child.flush();

    expect(chunks.length).toBeGreaterThan(0);
    const parsed = JSON.parse(chunks[0]);
    expect(parsed.component).toBe('test');
  });

  it('filters log levels: info logger does not output debug messages', () => {
    const chunks: string[] = [];
    const dest = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });

    const logger = createLogger('info', false, dest);
    logger.debug('should not appear');
    logger.info('should appear');
    logger.flush();

    expect(chunks.length).toBe(1);
    const parsed = JSON.parse(chunks[0]);
    expect(parsed.level).toBe(30); // info
  });

  it('creates a logger with pino-pretty transport when pretty=true', () => {
    // When pretty=true we use pino transport, which means we cannot pass a dest stream.
    // Just verify it returns a valid logger that can log without error.
    const logger = createLogger('debug', true);
    expect(logger).toBeDefined();
    expect(typeof logger.info).toBe('function');
    expect(typeof logger.debug).toBe('function');
    expect(typeof logger.child).toBe('function');
  });
});
