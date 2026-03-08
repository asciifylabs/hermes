import type { AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import type { ControllerProfile, AuthState } from './types.js';

export async function login(
  client: AxiosInstance,
  profile: ControllerProfile,
  username: string,
  password: string,
): Promise<AuthState> {
  const res = await client.post(profile.loginPath, { username, password });

  // Extract CSRF token -- prefer X-Updated-CSRF-Token over X-CSRF-Token
  const csrfToken =
    (res.headers['x-updated-csrf-token'] as string | undefined) ||
    (res.headers['x-csrf-token'] as string | undefined) ||
    null;

  if (csrfToken) {
    client.defaults.headers.common['X-CSRF-Token'] = csrfToken;
  }

  return { csrfToken, authenticated: true };
}

export function setupAuthInterceptor(
  client: AxiosInstance,
  profile: ControllerProfile,
  username: string,
  password: string,
): void {
  client.interceptors.response.use(
    (response) => {
      // Update CSRF token if rotated
      const newToken = response.headers['x-updated-csrf-token'] as string | undefined;
      if (newToken) {
        client.defaults.headers.common['X-CSRF-Token'] = newToken;
      }
      return response;
    },
    async (error) => {
      const originalRequest = error.config as InternalAxiosRequestConfig & { _retried?: boolean };

      if (error.response?.status === 401 && originalRequest && !originalRequest._retried) {
        originalRequest._retried = true;
        await login(client, profile, username, password);
        return client(originalRequest);
      }

      return Promise.reject(error);
    },
  );
}
