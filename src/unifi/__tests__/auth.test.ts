import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { login, setupAuthInterceptor } from '../auth.js';
import { CONTROLLER_PROFILES } from '../types.js';

function createMockClient() {
  const responseInterceptors: Array<{
    onFulfilled: (res: AxiosResponse) => AxiosResponse;
    onRejected: (err: unknown) => unknown;
  }> = [];

  const client = {
    post: vi.fn(),
    defaults: {
      headers: {
        common: {} as Record<string, string>,
      },
    },
    interceptors: {
      response: {
        use: vi.fn((onFulfilled: (res: AxiosResponse) => AxiosResponse, onRejected: (err: unknown) => unknown) => {
          responseInterceptors.push({ onFulfilled, onRejected });
        }),
      },
    },
    // Allow calling client as a function (for retry)
    request: vi.fn(),
  } as unknown as AxiosInstance & {
    post: ReturnType<typeof vi.fn>;
    request: ReturnType<typeof vi.fn>;
  };

  // Make client callable (axios instance is callable)
  const callableClient = Object.assign(
    vi.fn() as unknown as AxiosInstance,
    client,
  );

  return { client: callableClient, responseInterceptors };
}

describe('login', () => {
  it('POSTs to profile.loginPath with username and password', async () => {
    const { client } = createMockClient();
    const profile = CONTROLLER_PROFILES['unifi-os'];

    client.post.mockResolvedValueOnce({
      status: 200,
      headers: {},
    });

    await login(client, profile, 'admin', 'password123');

    expect(client.post).toHaveBeenCalledWith('/api/auth/login', {
      username: 'admin',
      password: 'password123',
    });
  });

  it('extracts X-CSRF-Token from response headers', async () => {
    const { client } = createMockClient();
    const profile = CONTROLLER_PROFILES['unifi-os'];

    client.post.mockResolvedValueOnce({
      status: 200,
      headers: {
        'x-csrf-token': 'csrf-token-123',
      },
    });

    const authState = await login(client, profile, 'admin', 'pass');

    expect(authState.authenticated).toBe(true);
    expect(authState.csrfToken).toBe('csrf-token-123');
    expect(client.defaults.headers.common['X-CSRF-Token']).toBe('csrf-token-123');
  });

  it('extracts X-Updated-CSRF-Token preferentially', async () => {
    const { client } = createMockClient();
    const profile = CONTROLLER_PROFILES['unifi-os'];

    client.post.mockResolvedValueOnce({
      status: 200,
      headers: {
        'x-csrf-token': 'old-token',
        'x-updated-csrf-token': 'new-token',
      },
    });

    const authState = await login(client, profile, 'admin', 'pass');

    expect(authState.csrfToken).toBe('new-token');
    expect(client.defaults.headers.common['X-CSRF-Token']).toBe('new-token');
  });

  it('returns AuthState with null csrfToken for self-hosted (no CSRF)', async () => {
    const { client } = createMockClient();
    const profile = CONTROLLER_PROFILES['self-hosted'];

    client.post.mockResolvedValueOnce({
      status: 200,
      headers: {},
    });

    const authState = await login(client, profile, 'admin', 'pass');

    expect(authState.authenticated).toBe(true);
    expect(authState.csrfToken).toBeNull();
  });
});

describe('setupAuthInterceptor', () => {
  it('updates CSRF token from X-Updated-CSRF-Token on successful responses', () => {
    const { client, responseInterceptors } = createMockClient();
    const profile = CONTROLLER_PROFILES['unifi-os'];

    setupAuthInterceptor(client, profile, 'admin', 'pass');

    expect(responseInterceptors.length).toBe(1);

    const response = {
      status: 200,
      headers: {
        'x-updated-csrf-token': 'rotated-token-456',
      },
    } as unknown as AxiosResponse;

    const result = responseInterceptors[0].onFulfilled(response);

    expect(result).toBe(response);
    expect(client.defaults.headers.common['X-CSRF-Token']).toBe('rotated-token-456');
  });

  it('on 401 response, re-calls login and retries the original request', async () => {
    const { client, responseInterceptors } = createMockClient();
    const profile = CONTROLLER_PROFILES['unifi-os'];

    // Setup login mock for re-auth
    client.post.mockResolvedValueOnce({
      status: 200,
      headers: { 'x-csrf-token': 'refreshed-token' },
    });

    // Setup retry mock
    (client as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      status: 200,
      data: { success: true },
    });

    setupAuthInterceptor(client, profile, 'admin', 'pass');

    const originalConfig = {
      url: '/api/s/default/stat/device',
      method: 'get',
    } as InternalAxiosRequestConfig;

    const error = {
      config: originalConfig,
      response: { status: 401 },
    };

    const result = await responseInterceptors[0].onRejected(error);

    // Should have called login
    expect(client.post).toHaveBeenCalledWith('/api/auth/login', {
      username: 'admin',
      password: 'pass',
    });

    // Should have retried the original request
    expect(originalConfig).toHaveProperty('_retried', true);
  });

  it('does not retry infinitely (marks request as _retried)', async () => {
    const { client, responseInterceptors } = createMockClient();
    const profile = CONTROLLER_PROFILES['unifi-os'];

    setupAuthInterceptor(client, profile, 'admin', 'pass');

    const originalConfig = {
      url: '/api/something',
      method: 'get',
      _retried: true, // Already retried
    } as InternalAxiosRequestConfig & { _retried: boolean };

    const error = {
      config: originalConfig,
      response: { status: 401 },
    };

    await expect(responseInterceptors[0].onRejected(error)).rejects.toBe(error);

    // Should NOT have called login
    expect(client.post).not.toHaveBeenCalled();
  });

  it('on non-401 errors, rejects normally', async () => {
    const { client, responseInterceptors } = createMockClient();
    const profile = CONTROLLER_PROFILES['unifi-os'];

    setupAuthInterceptor(client, profile, 'admin', 'pass');

    const error = {
      config: { url: '/api/something' },
      response: { status: 500 },
    };

    await expect(responseInterceptors[0].onRejected(error)).rejects.toBe(error);
  });
});
