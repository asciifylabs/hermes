export const COLLECTION_ENDPOINTS = {
  /** Device health, firmware, system stats (COLL-01, COLL-03, COLL-07) */
  devices: '/stat/device',

  /** Active connected clients (COLL-02) */
  clients: '/stat/sta',

  /** All clients including historical */
  allClients: '/stat/alluser',

  /** Rogue AP detection (COLL-04) */
  rogueAps: '/rest/rogueap',

  /** IDS/IPS events and alarms (COLL-05) */
  alarms: '/stat/alarm',

  /** Site-level DPI stats (COLL-06) */
  siteDpi: '/stat/sitedpi',

  /** Per-client DPI stats (COLL-06) */
  clientDpi: '/stat/stadpi',

  /** Network/VLAN configuration (COLL-08) */
  networkConf: '/rest/networkconf',

  /** Site health overview (COLL-09) */
  health: '/stat/health',

  /** Controller system info (COLL-09) */
  sysinfo: '/stat/sysinfo',
} as const;
