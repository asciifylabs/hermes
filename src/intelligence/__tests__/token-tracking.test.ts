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
  db.prepare(
    'INSERT INTO devices (mac, name, type, model, firmware, last_seen) VALUES (?, ?, ?, ?, ?, ?)',
  ).run('aa:bb:cc:dd:ee:01', 'AP-1', 'uap', 'U6-Pro', '7.1.0', new Date().toISOString());

  const insertBaseline = db.prepare(
    'INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (let h = 0; h < 168; h++) {
    insertBaseline.run('aa:bb:cc:dd:ee:01', 'channel_utilization', h, 30.0, 5.0, 200);
  }
}

function buildFinalResponse(recommendations: unknown[]) {
  return {
    id: 'msg_01',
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
      cache_creation_input_tokens: 50,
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
    detail: 'Channel utilization is 78%',
    affected_devices: ['aa:bb:cc:dd:ee:01'],
    action_items: ['Consider changing channel'],
  },
];

describe('agent token tracking callbacks', () => {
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

  it('createAgent accepts optional callbacks parameter', () => {
    const config = { intelligence: IntelligenceSchema.parse({}) };
    const onTokenUsage = vi.fn();
    const agent = createAgent(db, config, undefined, { onTokenUsage });
    expect(agent).toBeDefined();
  });

  it('calls onTokenUsage with token_usage after successful analyze()', async () => {
    seedObservationComplete(db);
    const config = { intelligence: IntelligenceSchema.parse({}) };
    const onTokenUsage = vi.fn();
    const agent = createAgent(db, config, undefined, { onTokenUsage });

    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const mockClient = new Anthropic();
    (agent as { _client: typeof mockClient })._client = mockClient;

    (mockClient.messages.create as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      buildFinalResponse(TEST_RECOMMENDATIONS),
    );

    await agent.analyze('rf');

    expect(onTokenUsage).toHaveBeenCalledOnce();
    expect(onTokenUsage).toHaveBeenCalledWith({
      input_tokens: 150,
      output_tokens: 100,
      cache_read_tokens: 200,
      cache_creation_tokens: 50,
    });
  });

  it('calls onAnalysisComplete with status success after successful analyze()', async () => {
    seedObservationComplete(db);
    const config = { intelligence: IntelligenceSchema.parse({}) };
    const onAnalysisComplete = vi.fn();
    const agent = createAgent(db, config, undefined, { onAnalysisComplete });

    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const mockClient = new Anthropic();
    (agent as { _client: typeof mockClient })._client = mockClient;

    (mockClient.messages.create as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      buildFinalResponse(TEST_RECOMMENDATIONS),
    );

    await agent.analyze('rf');

    expect(onAnalysisComplete).toHaveBeenCalledOnce();
    expect(onAnalysisComplete).toHaveBeenCalledWith('success');
  });

  it('calls onAnalysisComplete with status error when analyze() throws', async () => {
    seedObservationComplete(db);
    const config = { intelligence: IntelligenceSchema.parse({}) };
    const onAnalysisComplete = vi.fn();
    const agent = createAgent(db, config, undefined, { onAnalysisComplete });

    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const mockClient = new Anthropic();
    (agent as { _client: typeof mockClient })._client = mockClient;

    (mockClient.messages.create as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('Claude API rate limit'),
    );

    await expect(agent.analyze('rf')).rejects.toThrow('Claude API rate limit');

    expect(onAnalysisComplete).toHaveBeenCalledOnce();
    expect(onAnalysisComplete).toHaveBeenCalledWith('error');
  });

  it('works identically when no callbacks provided (backward compat)', async () => {
    seedObservationComplete(db);
    const config = { intelligence: IntelligenceSchema.parse({}) };
    // No callbacks parameter
    const agent = createAgent(db, config);

    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const mockClient = new Anthropic();
    (agent as { _client: typeof mockClient })._client = mockClient;

    (mockClient.messages.create as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      buildFinalResponse(TEST_RECOMMENDATIONS),
    );

    const result = await agent.analyze('rf');
    expect(result).not.toBeNull();
    expect(result!.recommendations.length).toBe(1);
    expect(result!.token_usage.input_tokens).toBe(150);
  });
});
