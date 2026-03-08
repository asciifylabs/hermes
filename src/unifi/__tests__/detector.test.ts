import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { detectControllerType } from '../detector.js';
import { CONTROLLER_PROFILES } from '../types.js';
import { buildApiPath, getLoginPath } from '../endpoints.js';

// Mock axios
vi.mock('axios', () => {
  return {
    default: {
      get: vi.fn(),
    },
  };
});

const mockedAxios = vi.mocked(axios);

describe('CONTROLLER_PROFILES', () => {
  it('unifi-os profile has correct values', () => {
    const profile = CONTROLLER_PROFILES['unifi-os'];
    expect(profile.type).toBe('unifi-os');
    expect(profile.loginPath).toBe('/api/auth/login');
    expect(profile.apiPrefix).toBe('/proxy/network');
    expect(profile.port).toBe(443);
  });

  it('self-hosted profile has correct values', () => {
    const profile = CONTROLLER_PROFILES['self-hosted'];
    expect(profile.type).toBe('self-hosted');
    expect(profile.loginPath).toBe('/api/login');
    expect(profile.apiPrefix).toBe('');
    expect(profile.port).toBe(8443);
  });
});

describe('buildApiPath', () => {
  it('prepends /proxy/network for unifi-os profile', () => {
    const profile = CONTROLLER_PROFILES['unifi-os'];
    const result = buildApiPath(profile, '/s/default/stat/device');
    expect(result).toBe('/proxy/network/s/default/stat/device');
  });

  it('returns path unchanged for self-hosted profile', () => {
    const profile = CONTROLLER_PROFILES['self-hosted'];
    const result = buildApiPath(profile, '/s/default/stat/device');
    expect(result).toBe('/s/default/stat/device');
  });
});

describe('getLoginPath', () => {
  it('returns correct login path for unifi-os', () => {
    const profile = CONTROLLER_PROFILES['unifi-os'];
    expect(getLoginPath(profile)).toBe('/api/auth/login');
  });

  it('returns correct login path for self-hosted', () => {
    const profile = CONTROLLER_PROFILES['self-hosted'];
    expect(getLoginPath(profile)).toBe('/api/login');
  });
});

describe('detectControllerType', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns unifi-os profile when probe at :443 returns 401', async () => {
    mockedAxios.get.mockResolvedValueOnce({ status: 401 });

    const profile = await detectControllerType('192.168.1.1');
    expect(profile.type).toBe('unifi-os');
    expect(profile.port).toBe(443);
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://192.168.1.1:443/api/users/self',
      expect.objectContaining({
        validateStatus: expect.any(Function),
      }),
    );
  });

  it('returns self-hosted profile when :443 fails but :8443/status returns 200', async () => {
    mockedAxios.get.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    mockedAxios.get.mockResolvedValueOnce({ status: 200 });

    const profile = await detectControllerType('192.168.1.1');
    expect(profile.type).toBe('self-hosted');
    expect(profile.port).toBe(8443);
  });

  it('throws Error when neither probe succeeds', async () => {
    mockedAxios.get.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    mockedAxios.get.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(detectControllerType('192.168.1.1')).rejects.toThrow(
      'Cannot detect controller type at 192.168.1.1',
    );
  });

  it('respects verifySsl parameter', async () => {
    mockedAxios.get.mockResolvedValueOnce({ status: 401 });

    await detectControllerType('192.168.1.1', true);

    const callArgs = mockedAxios.get.mock.calls[0];
    expect(callArgs[1]?.httpsAgent).toBeDefined();
  });

  it('returns unifi-os when probe returns 200 (already authenticated)', async () => {
    mockedAxios.get.mockResolvedValueOnce({ status: 200 });

    const profile = await detectControllerType('192.168.1.1');
    expect(profile.type).toBe('unifi-os');
  });
});
