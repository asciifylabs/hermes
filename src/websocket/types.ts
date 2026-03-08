import { z } from 'zod';

export const UnifiEventSchema = z.object({
  key: z.string(),
  msg: z.string().optional(),
  datetime: z.string().optional(),
}).passthrough();

export type UnifiEvent = z.infer<typeof UnifiEventSchema>;

export const UnifiEventMessageSchema = z.object({
  meta: z.object({
    rc: z.string(),
    message: z.string().optional(),
  }).passthrough().optional(),
  data: z.array(UnifiEventSchema),
}).passthrough();

export type UnifiEventMessage = z.infer<typeof UnifiEventMessageSchema>;

export const CRITICAL_EVENT_KEYS = [
  'EVT_AP_Lost',
  'EVT_AP_PossibleInterference',
  'EVT_SW_Lost',
  'EVT_GW_Lost',
  'EVT_IDS_IpSpoofing',
  'EVT_IDS_DstPortScan',
  'EVT_IDS_SrcPortScan',
] as const;

export const INFORMATIONAL_EVENT_KEYS = [
  'EVT_AP_Connected',
  'EVT_SW_Connected',
  'EVT_AP_Upgraded',
  'EVT_SW_Upgraded',
  'EVT_LAN_ClientNew',
] as const;

export type EventHandler = (event: UnifiEvent) => void | Promise<void>;
