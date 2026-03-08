import { z } from 'zod';
import type { ControllerType } from '../types.js';

export interface ControllerProfile {
  type: ControllerType;
  loginPath: string;
  apiPrefix: string;
  port: number;
}

export const CONTROLLER_PROFILES: Record<ControllerType, ControllerProfile> = {
  'unifi-os': {
    type: 'unifi-os',
    loginPath: '/api/auth/login',
    apiPrefix: '/proxy/network',
    port: 443,
  },
  'self-hosted': {
    type: 'self-hosted',
    loginPath: '/api/login',
    apiPrefix: '',
    port: 8443,
  },
};

export interface AuthState {
  csrfToken: string | null;
  authenticated: boolean;
}

// Zod schemas for UniFi API responses -- defensive with .passthrough()
export const LoginResponseSchema = z.object({
  unique_id: z.string().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
}).passthrough();

export const DeviceListResponseSchema = z.object({
  data: z.array(z.object({
    mac: z.string(),
    type: z.string().optional(),
    model: z.string().optional(),
    name: z.string().optional(),
  }).passthrough()),
}).passthrough();
