import { describe, it, expect } from 'vitest';
import { SentinelConfigSchema } from '../schema.js';
import { getEffectiveSites } from '../schema.js';

describe('getEffectiveSites', () => {
  it('resolves to ["default"] when only unifi.site is set', () => {
    const config = SentinelConfigSchema.parse({
      unifi: { site: 'default' },
    });

    expect(getEffectiveSites(config)).toEqual(['default']);
  });

  it('resolves to sites array when unifi.sites is provided', () => {
    const config = SentinelConfigSchema.parse({
      unifi: { sites: ['site-a', 'site-b'] },
    });

    expect(getEffectiveSites(config)).toEqual(['site-a', 'site-b']);
  });

  it('uses sites array when both site and sites are provided', () => {
    const config = SentinelConfigSchema.parse({
      unifi: { site: 'legacy', sites: ['site-a', 'site-b'] },
    });

    expect(getEffectiveSites(config)).toEqual(['site-a', 'site-b']);
  });

  it('falls back to [site] when sites is empty array', () => {
    const config = SentinelConfigSchema.parse({
      unifi: { site: 'mysite', sites: [] },
    });

    expect(getEffectiveSites(config)).toEqual(['mysite']);
  });

  it('parses config without sites field (backward compatibility)', () => {
    const config = SentinelConfigSchema.parse({
      unifi: { host: '192.168.1.1' },
    });

    // sites is optional, should not be present or be undefined
    expect(config.unifi.host).toBe('192.168.1.1');
    expect(config.unifi.site).toBe('default');
    expect(getEffectiveSites(config)).toEqual(['default']);
  });
});
