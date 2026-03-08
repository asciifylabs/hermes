import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { createTables } from '../../db/schema.js';
import { createAgent } from '../agent.js';
import { IntelligenceSchema } from '../../config/schema.js';

// Mock the Anthropic SDK
vi.mock('@anthropic-ai/sdk', () => {
  return {
    default: class MockAnthropic {
      messages = {
        create: vi.fn(),
      };
    },
  };
});

function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  createTables(db);
  return db;
}

function seedObservationComplete(db: Database.Database): void {
  // Insert devices
  db.prepare(
    'INSERT INTO devices (mac, name, type, model, firmware, last_seen) VALUES (?, ?, ?, ?, ?, ?)',
  ).run('aa:bb:cc:dd:ee:01', 'AP-1', 'uap', 'U6-Pro', '7.1.0', new Date().toISOString());

  // Insert enough baselines so observation is complete (sample_count >= 168)
  const insertBaseline = db.prepare(
    'INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (let h = 0; h < 168; h++) {
    insertBaseline.run('aa:bb:cc:dd:ee:01', 'channel_utilization', h, 30.0, 5.0, 200);
  }
}

function buildToolUseResponse(toolName: string, toolId: string, input: Record<string, unknown>) {
  return {
    id: 'msg_01',
    type: 'message',
    role: 'assistant',
    content: [
      {
        type: 'tool_use',
        id: toolId,
        name: toolName,
        input,
      },
    ],
    stop_reason: 'tool_use',
    model: 'claude-haiku-4-20250506',
    usage: {
      input_tokens: 100,
      output_tokens: 50,
      cache_creation_input_tokens: 200,
      cache_read_input_tokens: 0,
    },
  };
}

function buildFinalResponse(recommendations: unknown[]) {
  return {
    id: 'msg_02',
    type: 'message',
    role: 'assistant',
    content: [
      {
        type: 'text',
        text: JSON.stringify(recommendations),
      },
    ],
    stop_reason: 'end_turn',
    model: 'claude-haiku-4-20250506',
    usage: {
      input_tokens: 150,
      output_tokens: 100,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 200,
    },
  };
}

const TEST_RECOMMENDATIONS = [
  {
    type: 'rf',
    severity: 'warning',
    confidence: 0.85,
    title: 'High channel utilization on AP-1',
    detail: 'Channel utilization is 78%, well above baseline of 30%',
    affected_devices: ['aa:bb:cc:dd:ee:01'],
    action_items: ['Consider changing channel', 'Reduce TX power'],
  },
];

describe('agent', () => {
  let db: Database.Database;
  const originalEnv = process.env.ANTHROPIC_API_KEY;

  beforeEach(() => {
    db = createTestDb();
    process.env.ANTHROPIC_API_KEY = 'test-key-123';
  });

  afterEach(() => {
    db.close();
    if (originalEnv !== undefined) {
      process.env.ANTHROPIC_API_KEY = originalEnv;
    } else {
      delete process.env.ANTHROPIC_API_KEY;
    }
    vi.restoreAllMocks();
  });

  it('throws on missing ANTHROPIC_API_KEY', () => {
    delete process.env.ANTHROPIC_API_KEY;
    const config = { intelligence: IntelligenceSchema.parse({}) };
    expect(() => createAgent(db, config)).toThrow('ANTHROPIC_API_KEY');
  });

  it('skips analysis when observation incomplete', async () => {
    // No baselines inserted, so observation is incomplete
    const config = { intelligence: IntelligenceSchema.parse({}) };
    const agent = createAgent(db, config);
    const result = await agent.analyze();
    expect(result).toBeNull();
  });

  it('runs agentic loop with tool_use then end_turn', async () => {
    seedObservationComplete(db);
    const config = { intelligence: IntelligenceSchema.parse({}) };
    const agent = createAgent(db, config);

    // Get the mock client
    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const mockClient = new Anthropic();
    // Replace agent's internal client
    (agent as { _client: typeof mockClient })._client = mockClient;

    // First call: tool_use, second call: end_turn
    (mockClient.messages.create as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(
        buildToolUseResponse('query_devices', 'tool_01', { limit: 50 }),
      )
      .mockResolvedValueOnce(buildFinalResponse(TEST_RECOMMENDATIONS));

    const result = await agent.analyze('rf');
    expect(result).not.toBeNull();
    expect(result!.turns).toBe(2);
    expect(result!.recommendations.length).toBe(1);
    expect(result!.recommendations[0].title).toBe('High channel utilization on AP-1');
  });

  it('tracks token usage from responses', async () => {
    seedObservationComplete(db);
    const config = { intelligence: IntelligenceSchema.parse({}) };
    const agent = createAgent(db, config);

    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const mockClient = new Anthropic();
    (agent as { _client: typeof mockClient })._client = mockClient;

    (mockClient.messages.create as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      buildFinalResponse(TEST_RECOMMENDATIONS),
    );

    const result = await agent.analyze('comprehensive');
    expect(result).not.toBeNull();
    expect(result!.token_usage.input_tokens).toBe(150);
    expect(result!.token_usage.output_tokens).toBe(100);
    expect(result!.token_usage.cache_read_tokens).toBe(200);
    expect(result!.token_usage.cache_creation_tokens).toBe(0);
  });

  it('deduplicates recommendations by hash within 24h', async () => {
    seedObservationComplete(db);
    const config = { intelligence: IntelligenceSchema.parse({}) };
    const agent = createAgent(db, config);

    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const mockClient = new Anthropic();
    (agent as { _client: typeof mockClient })._client = mockClient;

    // First run
    (mockClient.messages.create as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      buildFinalResponse(TEST_RECOMMENDATIONS),
    );
    const result1 = await agent.analyze('rf');
    expect(result1).not.toBeNull();
    expect(result1!.recommendations.length).toBe(1);

    // Verify it was inserted
    const count1 = (
      db.prepare('SELECT COUNT(*) as count FROM recommendations').get() as {
        count: number;
      }
    ).count;
    expect(count1).toBe(1);

    // Second run with same recommendations
    (mockClient.messages.create as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      buildFinalResponse(TEST_RECOMMENDATIONS),
    );
    const result2 = await agent.analyze('rf');
    expect(result2).not.toBeNull();
    // Should have 0 new recommendations (deduplicated)
    expect(result2!.recommendations.length).toBe(0);

    // Still only 1 in DB
    const count2 = (
      db.prepare('SELECT COUNT(*) as count FROM recommendations').get() as {
        count: number;
      }
    ).count;
    expect(count2).toBe(1);
  });

  it('inserts non-duplicate recommendations into DB', async () => {
    seedObservationComplete(db);
    const config = { intelligence: IntelligenceSchema.parse({}) };
    const agent = createAgent(db, config);

    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const mockClient = new Anthropic();
    (agent as { _client: typeof mockClient })._client = mockClient;

    (mockClient.messages.create as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      buildFinalResponse(TEST_RECOMMENDATIONS),
    );

    await agent.analyze('rf');

    const rows = db.prepare('SELECT * FROM recommendations').all() as Array<{
      type: string;
      severity: string;
      title: string;
      confidence: number;
    }>;
    expect(rows.length).toBe(1);
    expect(rows[0].type).toBe('rf');
    expect(rows[0].severity).toBe('warning');
    expect(rows[0].title).toBe('High channel utilization on AP-1');
    expect(rows[0].confidence).toBe(0.85);
  });

  it('returns null from getLastResult initially', () => {
    const config = { intelligence: IntelligenceSchema.parse({}) };
    const agent = createAgent(db, config);
    expect(agent.getLastResult()).toBeNull();
  });
});

describe('IntelligenceSchema', () => {
  it('validates with all defaults', () => {
    const result = IntelligenceSchema.parse({});
    expect(result.enabled).toBe(true);
    expect(result.model).toBe('claude-haiku-4-20250506');
    expect(result.deep_model).toBe('claude-sonnet-4-5-20250929');
    expect(result.max_turns).toBe(10);
    expect(result.analysis_interval_ms).toBe(900000);
    expect(result.anomaly_threshold).toBe(2.5);
    expect(result.baseline_min_samples).toBe(168);
  });

  it('allows overriding defaults', () => {
    const result = IntelligenceSchema.parse({
      model: 'claude-sonnet-4-5-20250929',
      max_turns: 5,
    });
    expect(result.model).toBe('claude-sonnet-4-5-20250929');
    expect(result.max_turns).toBe(5);
  });
});
