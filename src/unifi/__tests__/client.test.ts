import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import https from 'node:https';

// Mock dependencies before importing
vi.mock('axios', () => {
  const mockInstance = {
    get: vi.fn(),
    post: vi.fn(),
    defaults: {
      headers: {
        common: {} as Record<string, string>,
      },
    },
    interceptors: {
      response: {
        use: vi.fn(),
      },
    },
  };

  return {
    default: {
      create: vi.fn(() => mockInstance),
      get: vi.fn(),
      __mockInstance: mockInstance,
    },
  };
});

vi.mock('axios-cookiejar-support', () => ({
  wrapper: vi.fn((ax: unknown) => ax),
}));

vi.mock('tough-cookie', () => ({
  CookieJar: class MockCookieJar {},
}));

vi.mock('../detector.js', () => ({
  detectControllerType: vi.fn(),
}));

vi.mock('../auth.js', () => ({
  login: vi.fn(),
  setupAuthInterceptor: vi.fn(),
}));

vi.mock('../../logging/logger.js', () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    child: vi.fn(() => ({
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    })),
  })),
}));

import axios from 'axios';
import { wrapper } from 'axios-cookiejar-support';
import { CookieJar } from 'tough-cookie';
import { createUnifiClient } from '../client.js';
import { detectControllerType } from '../detector.js';
import { login, setupAuthInterceptor } from '../auth.js';
import { CONTROLLER_PROFILES } from '../types.js';
import type { SentinelConfig } from '../../config/schema.js';
import type pino from 'pino';

const mockedDetect = vi.mocked(detectControllerType);
const mockedLogin = vi.mocked(login);
const mockedWrapper = vi.mocked(wrapper);

function makeConfig(overrides: Partial<SentinelConfig['unifi']> = {}): SentinelConfig {
  return {
    unifi: {
      host: '192.168.1.1',
      site: 'default',
      verify_ssl: false,
      ...overrides,
    },
    database: {
      path: './data/sentinel.db',
      wal_mode: true,
      batch_size: 100,
      flush_interval_ms: 5000,
      retention: {
        raw_days: 7,
        hourly_days: 90,
        daily_days: 365,
      },
    },
    logging: {
      level: 'info',
      pretty: false,
    },
  };
}

function makeLogger(): pino.Logger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    child: vi.fn(() => ({
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    })),
  } as unknown as pino.Logger;
}

describe('createUnifiClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates an axios instance with cookie jar support', () => {
    const config = makeConfig();
    const logger = makeLogger();

    const client = createUnifiClient(config, logger);

    expect(axios.create).toHaveBeenCalled();
    expect(wrapper).toHaveBeenCalled();
    // CookieJar is used as a constructor (class mock, not spy)
    expect(client).toBeDefined();
  });

  it('sets httpsAgent with rejectUnauthorized=false when verify_ssl is false', () => {
    const config = makeConfig({ verify_ssl: false });
    const logger = makeLogger();

    createUnifiClient(config, logger);

    const createCall = vi.mocked(axios.create).mock.calls[0][0];
    expect(createCall?.httpsAgent).toBeDefined();
    expect((createCall?.httpsAgent as https.Agent).options.rejectUnauthorized).toBe(false);
  });

  it('sets httpsAgent with rejectUnauthorized=true when verify_ssl is true', () => {
    const config = makeConfig({ verify_ssl: true });
    const logger = makeLogger();

    createUnifiClient(config, logger);

    const createCall = vi.mocked(axios.create).mock.calls[0][0];
    expect(createCall?.httpsAgent).toBeDefined();
    expect((createCall?.httpsAgent as https.Agent).options.rejectUnauthorized).toBe(true);
  });

  it('connect() detects controller type, logs in, and sets up interceptor', async () => {
    const config = makeConfig();
    const logger = makeLogger();

    mockedDetect.mockResolvedValueOnce(CONTROLLER_PROFILES['unifi-os']);
    mockedLogin.mockResolvedValueOnce({ authenticated: true, csrfToken: 'token-123' });

    const client = createUnifiClient(config, logger);

    process.env.UNIFI_USERNAME = 'admin';
    process.env.UNIFI_PASSWORD = 'pass';
    try {
      await client.connect();
    } finally {
      delete process.env.UNIFI_USERNAME;
      delete process.env.UNIFI_PASSWORD;
    }

    expect(detectControllerType).toHaveBeenCalledWith('192.168.1.1', false);
    expect(login).toHaveBeenCalled();
    expect(setupAuthInterceptor).toHaveBeenCalled();
  });
});

describe('UnifiClient reconnection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries connect with exponential backoff on connection failure', async () => {
    const config = makeConfig();
    const logger = makeLogger();

    // Fail twice, succeed on third
    mockedDetect
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValueOnce(CONTROLLER_PROFILES['unifi-os']);
    mockedLogin.mockResolvedValueOnce({ authenticated: true, csrfToken: 'tok' });

    const client = createUnifiClient(config, logger);

    process.env.UNIFI_USERNAME = 'admin';
    process.env.UNIFI_PASSWORD = 'pass';

    const connectPromise = client.connect({ maxRetries: 3 });

    // First retry after 1s
    await vi.advanceTimersByTimeAsync(1000);
    // Second retry after 2s
    await vi.advanceTimersByTimeAsync(2000);

    const result = await connectPromise;

    delete process.env.UNIFI_USERNAME;
    delete process.env.UNIFI_PASSWORD;

    expect(mockedDetect).toHaveBeenCalledTimes(3);
  });

  it('throws after max retries exceeded', async () => {
    const config = makeConfig();
    const logger = makeLogger();

    mockedDetect.mockImplementation(() => Promise.reject(new Error('ECONNREFUSED')));

    const client = createUnifiClient(config, logger);

    process.env.UNIFI_USERNAME = 'admin';
    process.env.UNIFI_PASSWORD = 'pass';

    // Attach rejection handler immediately to avoid unhandled rejection
    const connectPromise = client.connect({ maxRetries: 2 }).catch((err: Error) => err);

    // Advance through retry delay (1s for first retry)
    await vi.advanceTimersByTimeAsync(1000);

    const result = await connectPromise;
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toBe('ECONNREFUSED');

    delete process.env.UNIFI_USERNAME;
    delete process.env.UNIFI_PASSWORD;

    mockedDetect.mockReset();
  });
});
