import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('CLI Formatters', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let logs: string[];

  beforeEach(() => {
    logs = [];
    logSpy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    });
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  describe('formatStatus', () => {
    it('should display device count header', async () => {
      const { formatStatus } = await import('../formatters.js');
      formatStatus({
        devices: [
          { mac: 'AA:BB:CC:DD:EE:01', name: 'Living Room AP', type: 'uap', model: 'U6-Pro', firmware: '6.5.28', last_seen: '2026-03-08T10:00:00Z', site: 'default' },
          { mac: 'AA:BB:CC:DD:EE:02', name: 'Bedroom AP', type: 'uap', model: 'U6-Lite', firmware: '6.5.28', last_seen: '2026-03-08T09:30:00Z', site: 'default' },
        ],
        device_count: 2,
        timestamp: '2026-03-08T10:05:00Z',
      });

      const output = logs.join('\n');
      expect(output).toContain('2 device');
      expect(output).toContain('Living Room AP');
      expect(output).toContain('Bedroom AP');
      expect(output).toContain('U6-Pro');
    });

    it('should group devices by type', async () => {
      const { formatStatus } = await import('../formatters.js');
      formatStatus({
        devices: [
          { mac: 'AA:BB:CC:DD:EE:01', name: 'Main AP', type: 'uap', model: 'U6-Pro', firmware: '6.5.28', last_seen: '2026-03-08T10:00:00Z', site: 'default' },
          { mac: 'AA:BB:CC:DD:EE:02', name: 'Core Switch', type: 'usw', model: 'USW-24', firmware: '6.5.28', last_seen: '2026-03-08T10:00:00Z', site: 'default' },
        ],
        device_count: 2,
        timestamp: '2026-03-08T10:05:00Z',
      });

      const output = logs.join('\n');
      expect(output).toContain('Main AP');
      expect(output).toContain('Core Switch');
    });
  });

  describe('formatRecommendations', () => {
    it('should print "No active recommendations" when empty', async () => {
      const { formatRecommendations } = await import('../formatters.js');
      formatRecommendations({ recommendations: [], count: 0 });

      const output = logs.join('\n');
      expect(output).toContain('No active recommendations');
    });

    it('should display severity prefix and title', async () => {
      const { formatRecommendations } = await import('../formatters.js');
      formatRecommendations({
        recommendations: [
          {
            id: 1,
            type: 'rf',
            severity: 'critical',
            confidence: 0.95,
            title: 'High channel interference on Living Room AP',
            detail: 'Channel 6 has significant co-channel interference from 3 neighboring networks',
            affected_devices: ['AA:BB:CC:DD:EE:01'],
            action_items: ['Switch to channel 11'],
            created_at: '2026-03-08T08:00:00Z',
            acted_on: false,
            resolved_at: null,
          },
          {
            id: 2,
            type: 'security',
            severity: 'warning',
            confidence: 0.8,
            title: 'Unknown device detected',
            detail: 'A new device was seen on the network',
            affected_devices: [],
            action_items: [],
            created_at: '2026-03-08T09:00:00Z',
            acted_on: false,
            resolved_at: null,
          },
        ],
        count: 2,
      });

      const output = logs.join('\n');
      expect(output).toContain('[CRITICAL]');
      expect(output).toContain('High channel interference');
      expect(output).toContain('[WARNING]');
      expect(output).toContain('Unknown device detected');
    });
  });

  describe('formatTelemetry', () => {
    it('should display telemetry data table', async () => {
      const { formatTelemetry } = await import('../formatters.js');
      formatTelemetry({
        data: [
          { device_mac: 'AA:BB:CC:DD:EE:01', metric: 'cpu_usage', avg_value: 45.2, hour: '2026-03-08T10:00:00Z' },
          { device_mac: 'AA:BB:CC:DD:EE:01', metric: 'memory_usage', avg_value: 62.1, hour: '2026-03-08T10:00:00Z' },
        ],
        count: 2,
        resolution: 'hourly',
      });

      const output = logs.join('\n');
      expect(output).toContain('AA:BB:CC:DD:EE:01');
      expect(output).toContain('cpu_usage');
      expect(output).toContain('45.2');
    });
  });

  describe('formatQueryResult', () => {
    it('should display the answer text', async () => {
      const { formatQueryResult } = await import('../formatters.js');
      formatQueryResult({
        answer: 'The bedroom AP is experiencing high channel interference.',
      });

      const output = logs.join('\n');
      expect(output).toContain('The bedroom AP is experiencing high channel interference.');
    });

    it('should display token usage when present', async () => {
      const { formatQueryResult } = await import('../formatters.js');
      formatQueryResult({
        answer: 'Network looks healthy.',
        token_usage: { input_tokens: 500, output_tokens: 200 },
      });

      const output = logs.join('\n');
      expect(output).toContain('500');
      expect(output).toContain('200');
    });
  });
});

describe('CLI Program Configuration', () => {
  it('should have status, recommendations, ask, and history commands', async () => {
    const { program } = await import('../cli.js');
    const commandNames = program.commands.map((cmd) => cmd.name());
    expect(commandNames).toContain('status');
    expect(commandNames).toContain('recommendations');
    expect(commandNames).toContain('ask');
    expect(commandNames).toContain('history');
  });

  it('should have --host option with default localhost:3000', async () => {
    const { program } = await import('../cli.js');
    const hostOption = program.options.find((o) => o.long === '--host');
    expect(hostOption).toBeDefined();
    expect(hostOption!.defaultValue).toBe('http://localhost:3000');
  });
});
