import https from 'node:https';
import axios from 'axios';
import { CONTROLLER_PROFILES } from './types.js';
import type { ControllerProfile } from './types.js';

export async function detectControllerType(
  host: string,
  verifySsl: boolean = false,
): Promise<ControllerProfile> {
  const httpsAgent = new https.Agent({ rejectUnauthorized: verifySsl });

  // Try UDM-style auth endpoint first (more common target hardware)
  try {
    const res = await axios.get(`https://${host}:443/api/users/self`, {
      validateStatus: (s) => s === 401 || s === 200,
      httpsAgent,
      timeout: 5000,
    });
    if (res.status === 401 || res.status === 200) {
      return CONTROLLER_PROFILES['unifi-os'];
    }
  } catch {
    // fall through to self-hosted probe
  }

  // Try self-hosted controller
  try {
    const res = await axios.get(`https://${host}:8443/status`, {
      httpsAgent,
      timeout: 5000,
    });
    if (res.status === 200) {
      return CONTROLLER_PROFILES['self-hosted'];
    }
  } catch {
    // fall through to error
  }

  throw new Error(`Cannot detect controller type at ${host}`);
}
