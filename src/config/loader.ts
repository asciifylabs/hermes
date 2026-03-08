import { existsSync, readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { SentinelConfigSchema, type SentinelConfig } from './schema.js';

export function loadConfig(configPath: string): SentinelConfig {
  let rawConfig: Record<string, unknown> = {};

  if (existsSync(configPath)) {
    const fileContent = readFileSync(configPath, 'utf-8');
    const parsed = yaml.load(fileContent);
    if (parsed && typeof parsed === 'object') {
      rawConfig = parsed as Record<string, unknown>;
    }
  }

  return SentinelConfigSchema.parse(rawConfig);
}

export function getCredentials(): { username: string; password: string } {
  const username = process.env.UNIFI_USERNAME;
  const password = process.env.UNIFI_PASSWORD;

  if (!username || !password) {
    throw new Error(
      'UNIFI_USERNAME and UNIFI_PASSWORD environment variables are required',
    );
  }

  return { username, password };
}
