import type { ControllerProfile } from './types.js';

export function buildApiPath(profile: ControllerProfile, path: string): string {
  return `${profile.apiPrefix}${path}`;
}

export function getLoginPath(profile: ControllerProfile): string {
  return profile.loginPath;
}
