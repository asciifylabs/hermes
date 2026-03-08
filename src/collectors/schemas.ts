import { z } from 'zod';

export const RadioTableEntrySchema = z.object({
  radio: z.string(),
  channel: z.number().optional(),
  tx_power: z.number().optional(),
  ht: z.number().optional(),
  min_rssi_enabled: z.boolean().optional(),
}).passthrough();

export const RadioTableStatsSchema = z.object({
  radio: z.string(),
  cu_total: z.number().optional(),
  cu_self_rx: z.number().optional(),
  cu_self_tx: z.number().optional(),
  satisfaction: z.number().optional(),
  channel: z.number().optional(),
  tx_power: z.number().optional(),
  num_sta: z.number().optional(),
}).passthrough();

export const DeviceSchema = z.object({
  mac: z.string(),
  type: z.string().optional(),
  model: z.string().optional(),
  name: z.string().optional(),
  state: z.number().optional(),
  version: z.string().optional(),
  upgrade_to_firmware: z.string().optional().nullable(),
  uptime: z.number().optional(),
  'system-stats': z.object({
    cpu: z.string().optional(),
    mem: z.string().optional(),
    uptime: z.string().optional(),
  }).passthrough().optional(),
  last_seen: z.number().optional(),
  radio_table: z.array(RadioTableEntrySchema).optional(),
  radio_table_stats: z.array(RadioTableStatsSchema).optional(),
}).passthrough();

export const ClientSchema = z.object({
  mac: z.string(),
  hostname: z.string().optional(),
  ip: z.string().optional(),
  rssi: z.number().optional(),
  signal: z.number().optional(),
  channel: z.number().optional(),
  tx_bytes: z.number().optional(),
  rx_bytes: z.number().optional(),
  ap_mac: z.string().optional(),
  network: z.string().optional(),
}).passthrough();

export function createResponseSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    data: z.array(itemSchema),
    meta: z.object({
      rc: z.string(),
    }).passthrough().optional(),
  }).passthrough();
}

export const AlarmSchema = z.object({
  _id: z.string().optional(),
  key: z.string(),
  msg: z.string().optional(),
  datetime: z.string().optional(),
  catname: z.string().optional(),
  inner_alert_severity: z.string().optional(),
  src_ip: z.string().optional(),
  dst_ip: z.string().optional(),
}).passthrough();

export const DpiCategorySchema = z.object({
  cat: z.number(),
  rx_bytes: z.number().optional(),
  tx_bytes: z.number().optional(),
  rx_packets: z.number().optional(),
  tx_packets: z.number().optional(),
}).passthrough();

export const RogueApSchema = z.object({
  bssid: z.string(),
  essid: z.string().optional(),
  channel: z.number().optional(),
  rssi: z.number().optional(),
  age: z.number().optional(),
  is_rogue: z.boolean().optional(),
  ap_mac: z.string().optional(),
  radio: z.string().optional(),
}).passthrough();

export const NetworkConfSchema = z.object({
  _id: z.string().optional(),
  name: z.string().optional(),
  purpose: z.string().optional(),
  vlan_enabled: z.boolean().optional(),
  vlan: z.string().optional(),
  subnet: z.string().optional(),
  dhcpd_enabled: z.boolean().optional(),
  networkgroup: z.string().optional(),
}).passthrough();

export const HealthSubsystemSchema = z.object({
  subsystem: z.string(),
  status: z.string().optional(),
  num_sta: z.number().optional(),
  num_ap: z.number().optional(),
  tx_bytes_r: z.number().optional(),
  rx_bytes_r: z.number().optional(),
  num_adopted: z.number().optional(),
}).passthrough();

export const SysinfoSchema = z.object({
  version: z.string().optional(),
  hostname: z.string().optional(),
  uptime: z.number().optional(),
}).passthrough();

export type Device = z.infer<typeof DeviceSchema>;
export type Client = z.infer<typeof ClientSchema>;
export type RadioTableEntry = z.infer<typeof RadioTableEntrySchema>;
export type RadioTableStats = z.infer<typeof RadioTableStatsSchema>;
export type Alarm = z.infer<typeof AlarmSchema>;
export type DpiCategory = z.infer<typeof DpiCategorySchema>;
export type RogueAp = z.infer<typeof RogueApSchema>;
export type NetworkConf = z.infer<typeof NetworkConfSchema>;
export type HealthSubsystem = z.infer<typeof HealthSubsystemSchema>;
export type Sysinfo = z.infer<typeof SysinfoSchema>;
