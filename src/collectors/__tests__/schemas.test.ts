import { describe, it, expect } from 'vitest';
import {
  DeviceSchema,
  ClientSchema,
  RadioTableEntrySchema,
  RadioTableStatsSchema,
  createResponseSchema,
} from '../schemas.js';

describe('DeviceSchema', () => {
  it('parses a valid device with all fields', () => {
    const device = {
      mac: 'aa:bb:cc:dd:ee:ff',
      type: 'uap',
      model: 'U7PG2',
      name: 'AP-Living-Room',
      state: 1,
      version: '6.6.55',
      upgrade_to_firmware: '6.6.77',
      uptime: 86400,
      'system-stats': { cpu: '12.3', mem: '45.6', uptime: '86400' },
      last_seen: 1709900000,
      radio_table: [{ radio: 'ng', channel: 6, tx_power: 20 }],
      radio_table_stats: [{ radio: 'ng', cu_total: 45, satisfaction: 88 }],
    };

    const result = DeviceSchema.safeParse(device);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.mac).toBe('aa:bb:cc:dd:ee:ff');
      expect(result.data.type).toBe('uap');
      expect(result.data.upgrade_to_firmware).toBe('6.6.77');
    }
  });

  it('parses device with only mac (all others optional)', () => {
    const result = DeviceSchema.safeParse({ mac: '00:11:22:33:44:55' });
    expect(result.success).toBe(true);
  });

  it('fails when mac is missing', () => {
    const result = DeviceSchema.safeParse({ type: 'uap', name: 'test' });
    expect(result.success).toBe(false);
  });

  it('passes through unknown fields', () => {
    const result = DeviceSchema.safeParse({
      mac: 'aa:bb:cc:dd:ee:ff',
      some_future_field: 'value',
      nested_unknown: { deep: true },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect((result.data as Record<string, unknown>).some_future_field).toBe('value');
    }
  });

  it('handles null upgrade_to_firmware', () => {
    const result = DeviceSchema.safeParse({
      mac: 'aa:bb:cc:dd:ee:ff',
      upgrade_to_firmware: null,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.upgrade_to_firmware).toBeNull();
    }
  });
});

describe('ClientSchema', () => {
  it('parses a valid client with all fields', () => {
    const client = {
      mac: 'ff:ee:dd:cc:bb:aa',
      hostname: 'MacBook-Pro',
      ip: '192.168.1.100',
      rssi: -55,
      signal: -55,
      channel: 36,
      tx_bytes: 1234567890,
      rx_bytes: 9876543210,
      ap_mac: 'aa:bb:cc:dd:ee:ff',
      network: 'LAN',
    };

    const result = ClientSchema.safeParse(client);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.mac).toBe('ff:ee:dd:cc:bb:aa');
      expect(result.data.rssi).toBe(-55);
      expect(result.data.ap_mac).toBe('aa:bb:cc:dd:ee:ff');
    }
  });

  it('parses client with only mac', () => {
    const result = ClientSchema.safeParse({ mac: '00:11:22:33:44:55' });
    expect(result.success).toBe(true);
  });

  it('fails when mac is missing', () => {
    const result = ClientSchema.safeParse({ hostname: 'test', ip: '1.2.3.4' });
    expect(result.success).toBe(false);
  });

  it('passes through unknown fields', () => {
    const result = ClientSchema.safeParse({
      mac: 'ff:ee:dd:cc:bb:aa',
      unknown_field: 42,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect((result.data as Record<string, unknown>).unknown_field).toBe(42);
    }
  });
});

describe('RadioTableEntrySchema', () => {
  it('parses radio table entry', () => {
    const result = RadioTableEntrySchema.safeParse({
      radio: 'ng',
      channel: 6,
      tx_power: 20,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.radio).toBe('ng');
      expect(result.data.channel).toBe(6);
    }
  });

  it('fails when radio is missing', () => {
    const result = RadioTableEntrySchema.safeParse({ channel: 6 });
    expect(result.success).toBe(false);
  });
});

describe('RadioTableStatsSchema', () => {
  it('parses radio table stats entry', () => {
    const result = RadioTableStatsSchema.safeParse({
      radio: 'na',
      cu_total: 45,
      cu_self_rx: 10,
      cu_self_tx: 15,
      satisfaction: 88,
      channel: 36,
      tx_power: 23,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.radio).toBe('na');
      expect(result.data.cu_total).toBe(45);
      expect(result.data.satisfaction).toBe(88);
    }
  });

  it('fails when radio is missing', () => {
    const result = RadioTableStatsSchema.safeParse({ cu_total: 45 });
    expect(result.success).toBe(false);
  });
});

describe('createResponseSchema', () => {
  it('wraps an item schema in UniFi response format', () => {
    const schema = createResponseSchema(DeviceSchema);
    const result = schema.safeParse({
      data: [{ mac: 'aa:bb:cc:dd:ee:ff', type: 'uap' }],
      meta: { rc: 'ok' },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.data).toHaveLength(1);
      expect(result.data.data[0].mac).toBe('aa:bb:cc:dd:ee:ff');
    }
  });

  it('allows response without meta', () => {
    const schema = createResponseSchema(ClientSchema);
    const result = schema.safeParse({
      data: [{ mac: 'ff:ee:dd:cc:bb:aa' }],
    });
    expect(result.success).toBe(true);
  });

  it('passes through unknown response fields', () => {
    const schema = createResponseSchema(DeviceSchema);
    const result = schema.safeParse({
      data: [{ mac: 'aa:bb:cc:dd:ee:ff' }],
      meta: { rc: 'ok' },
      extra_field: true,
    });
    expect(result.success).toBe(true);
  });
});
