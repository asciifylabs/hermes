import https from 'node:https';
import axios from 'axios';
import type { AxiosInstance, AxiosResponse } from 'axios';
import { wrapper } from 'axios-cookiejar-support';
import { CookieJar } from 'tough-cookie';
import type pino from 'pino';

import type { SentinelConfig } from '../config/schema.js';
import type { ControllerProfile } from './types.js';
import { detectControllerType } from './detector.js';
import { login, setupAuthInterceptor } from './auth.js';
import { buildApiPath } from './endpoints.js';

export interface ConnectOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
}

const DEFAULT_CONNECT_OPTIONS: Required<ConnectOptions> = {
  maxRetries: 10,
  initialDelayMs: 1000,
  maxDelayMs: 60000,
  backoffFactor: 2,
};

export interface UnifiClient {
  readonly axios: AxiosInstance;
  profile: ControllerProfile | null;
  connect(options?: ConnectOptions): Promise<void>;
  get<T = unknown>(path: string): Promise<AxiosResponse<T>>;
  post<T = unknown>(path: string, data?: unknown): Promise<AxiosResponse<T>>;
}

export function createUnifiClient(
  config: SentinelConfig,
  logger: pino.Logger,
): UnifiClient {
  const log = logger.child({ component: 'unifi-client' });

  const jar = new CookieJar();
  const httpsAgent = new https.Agent({
    rejectUnauthorized: config.unifi.verify_ssl,
  });

  const instance = wrapper(axios.create({
    baseURL: `https://${config.unifi.host}`,
    httpsAgent,
    jar,
    withCredentials: true,
    timeout: 30000,
  }));

  let profile: ControllerProfile | null = null;

  async function connectOnce(): Promise<void> {
    const username = process.env.UNIFI_USERNAME;
    const password = process.env.UNIFI_PASSWORD;

    if (!username || !password) {
      throw new Error('UNIFI_USERNAME and UNIFI_PASSWORD environment variables are required');
    }

    profile = await detectControllerType(config.unifi.host, config.unifi.verify_ssl);
    log.info({ controllerType: profile.type, port: profile.port }, 'Detected controller type');

    // Update baseURL with detected port
    instance.defaults.baseURL = `https://${config.unifi.host}:${profile.port}`;

    const authState = await login(instance, profile, username, password);
    log.info({ hasCsrf: !!authState.csrfToken }, 'Authenticated to UniFi controller');

    setupAuthInterceptor(instance, profile, username, password);
  }

  async function connect(options: ConnectOptions = {}): Promise<void> {
    const opts = { ...DEFAULT_CONNECT_OPTIONS, ...options };
    let delay = opts.initialDelayMs;
    let attempt = 0;

    while (true) {
      try {
        await connectOnce();
        return;
      } catch (err) {
        attempt++;
        if (attempt >= opts.maxRetries) {
          log.error({ attempt, error: (err as Error).message }, 'Max retries exceeded, giving up');
          throw err;
        }

        log.warn(
          { attempt, maxRetries: opts.maxRetries, nextRetryMs: delay, error: (err as Error).message },
          'Connection failed, retrying with backoff',
        );

        await new Promise((resolve) => setTimeout(resolve, delay));
        delay = Math.min(delay * opts.backoffFactor, opts.maxDelayMs);
      }
    }
  }

  return {
    get axios() { return instance; },
    get profile() { return profile; },
    set profile(p: ControllerProfile | null) { profile = p; },
    connect,
    async get<T = unknown>(path: string): Promise<AxiosResponse<T>> {
      if (!profile) throw new Error('Not connected. Call connect() first.');
      return instance.get<T>(buildApiPath(profile, path));
    },
    async post<T = unknown>(path: string, data?: unknown): Promise<AxiosResponse<T>> {
      if (!profile) throw new Error('Not connected. Call connect() first.');
      return instance.post<T>(buildApiPath(profile, path), data);
    },
  };
}
