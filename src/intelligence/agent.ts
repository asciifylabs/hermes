import type Database from 'better-sqlite3';
import Anthropic from '@anthropic-ai/sdk';
import { isObservationComplete } from '../baseline/engine.js';
import { createTools } from './tools.js';
import { captureSnapshot, computeDelta, hashRecommendation, type AnalysisSnapshot } from './delta.js';
import { SYSTEM_PROMPT, buildAnalysisPrompt } from './prompts.js';
import type { AnalysisType, AnalysisResult, Recommendation } from './types.js';

/** Minimal config shape the agent needs */
interface AgentConfig {
  intelligence: {
    model: string;
    max_turns: number;
    baseline_min_samples: number;
  };
}

/** Logger interface (optional) */
interface Logger {
  info: (msg: string, ...args: unknown[]) => void;
  warn: (msg: string, ...args: unknown[]) => void;
  error: (msg: string, ...args: unknown[]) => void;
  debug: (msg: string, ...args: unknown[]) => void;
}

const noopLogger: Logger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
};

/** Optional callbacks for monitoring agent behavior */
export interface AgentCallbacks {
  onTokenUsage?: (usage: { input_tokens: number; output_tokens: number; cache_read_tokens: number; cache_creation_tokens: number }) => void;
  onAnalysisComplete?: (status: 'success' | 'error') => void;
}

/** Agent interface returned by createAgent */
export interface Agent {
  analyze: (analysisType?: AnalysisType) => Promise<AnalysisResult | null>;
  getLastResult: () => AnalysisResult | null;
  /** Exposed for testing -- replace the internal Anthropic client */
  _client: Anthropic;
}

/**
 * Create a Claude intelligence agent that runs manual agentic loops
 * for network analysis.
 *
 * @param db - SQLite database connection
 * @param config - Configuration with intelligence section
 * @param logger - Optional pino-compatible logger
 */
export function createAgent(
  db: Database.Database,
  config: AgentConfig,
  logger?: Logger,
  callbacks?: AgentCallbacks,
): Agent {
  const log = logger ?? noopLogger;
  const { model, max_turns, baseline_min_samples } = config.intelligence;

  // Validate API key at construction time
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error(
      'ANTHROPIC_API_KEY environment variable is required. Set it to your Anthropic API key.',
    );
  }

  let client = new Anthropic();
  const tools = createTools(db);
  let previousSnapshot: AnalysisSnapshot | null = null;
  let lastResult: AnalysisResult | null = null;

  // Build a lookup map for tool execution
  const toolMap = new Map<string, (input: Record<string, unknown>) => Promise<string>>();
  for (const tool of tools) {
    if ('run' in tool && typeof tool.run === 'function') {
      toolMap.set(tool.name, tool.run as (input: Record<string, unknown>) => Promise<string>);
    }
  }

  /**
   * Store a recommendation if not deduplicated.
   * Returns true if inserted, false if a duplicate exists in the last 24h.
   */
  function storeRecommendation(rec: Recommendation): boolean {
    // Check for existing active recommendation with same hash in last 24h
    const existing = db
      .prepare(
        `SELECT id FROM recommendations
       WHERE title = ? AND type = ?
         AND created_at > datetime('now', '-24 hours')
         AND (resolved_at IS NULL OR resolved_at = '')`,
      )
      .get(rec.title, rec.type) as { id: number } | undefined;

    if (existing) {
      return false;
    }

    db.prepare(
      `INSERT INTO recommendations (type, severity, confidence, title, detail, affected_devices, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      rec.type,
      rec.severity,
      rec.confidence,
      rec.title,
      rec.detail,
      JSON.stringify(rec.affected_devices),
      new Date().toISOString(),
    );

    return true;
  }

  async function analyze(
    analysisType: AnalysisType = 'comprehensive',
  ): Promise<AnalysisResult | null> {
    // Check observation period
    if (!isObservationComplete(db, baseline_min_samples)) {
      log.info('Observation mode active, skipping analysis');
      return null;
    }

    // Capture current snapshot and compute delta
    const currentSnapshot = captureSnapshot(db);
    const delta = computeDelta(previousSnapshot, currentSnapshot);

    // Build initial messages
    const messages: Anthropic.MessageParam[] = [
      { role: 'user', content: buildAnalysisPrompt(delta, analysisType) },
    ];

    // Token tracking
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCacheCreationTokens = 0;
    let totalCacheReadTokens = 0;
    let turns = 0;

    try {
      // Manual agentic loop
      for (let turn = 0; turn < max_turns; turn++) {
        turns++;

        const response = await client.messages.create({
          model,
          max_tokens: 4096,
          system: SYSTEM_PROMPT as Anthropic.TextBlockParam[],
          tools: tools as Anthropic.Tool[],
          messages,
        });

        // Track token usage
        const usage = response.usage as {
          input_tokens: number;
          output_tokens: number;
          cache_creation_input_tokens?: number;
          cache_read_input_tokens?: number;
        };
        totalInputTokens += usage.input_tokens;
        totalOutputTokens += usage.output_tokens;
        totalCacheCreationTokens += usage.cache_creation_input_tokens ?? 0;
        totalCacheReadTokens += usage.cache_read_input_tokens ?? 0;

        // Push assistant response to messages
        messages.push({ role: 'assistant', content: response.content });

        // If not tool_use, we have the final response
        if (response.stop_reason !== 'tool_use') {
          break;
        }

        // Execute tools and build tool results
        const toolResults: Anthropic.ToolResultBlockParam[] = [];
        for (const block of response.content) {
          if (block.type === 'tool_use') {
            const handler = toolMap.get(block.name);
            if (handler) {
              try {
                const result = await handler(block.input as Record<string, unknown>);
                toolResults.push({
                  type: 'tool_result',
                  tool_use_id: block.id,
                  content: result,
                });
              } catch (err) {
                log.error(`Tool ${block.name} failed: ${err}`);
                toolResults.push({
                  type: 'tool_result',
                  tool_use_id: block.id,
                  content: JSON.stringify({ error: String(err) }),
                  is_error: true,
                });
              }
            } else {
              log.warn(`Unknown tool requested: ${block.name}`);
              toolResults.push({
                type: 'tool_result',
                tool_use_id: block.id,
                content: JSON.stringify({ error: `Unknown tool: ${block.name}` }),
                is_error: true,
              });
            }
          }
        }

        messages.push({ role: 'user', content: toolResults });
      }
    } catch (err) {
      callbacks?.onAnalysisComplete?.('error');
      throw err;
    }

    // Parse recommendations from final response text
    const lastMessage = messages[messages.length - 1];
    let parsedRecs: Array<{
      type: AnalysisType;
      severity: 'critical' | 'warning' | 'info';
      confidence: number;
      title: string;
      detail: string;
      affected_devices: string[];
      action_items: string[];
    }> = [];

    if (lastMessage.role === 'assistant' && Array.isArray(lastMessage.content)) {
      for (const block of lastMessage.content) {
        if (typeof block === 'object' && 'type' in block && block.type === 'text' && 'text' in block) {
          try {
            const text = (block as { text: string }).text;
            // Try to extract JSON array from the text
            const jsonMatch = text.match(/\[[\s\S]*\]/);
            if (jsonMatch) {
              parsedRecs = JSON.parse(jsonMatch[0]);
            }
          } catch {
            log.warn('Failed to parse recommendations JSON from response');
          }
        }
      }
    }

    // Deduplicate and store recommendations
    const storedRecs: Recommendation[] = [];
    for (const rec of parsedRecs) {
      const hash = hashRecommendation(
        rec.type,
        rec.affected_devices ?? [],
        rec.title,
      );

      const fullRec: Recommendation = {
        type: rec.type,
        severity: rec.severity,
        confidence: rec.confidence,
        title: rec.title,
        detail: rec.detail,
        affected_devices: rec.affected_devices ?? [],
        action_items: rec.action_items ?? [],
        hash,
      };

      if (storeRecommendation(fullRec)) {
        storedRecs.push(fullRec);
      } else {
        log.debug(`Deduplicated recommendation: ${rec.title}`);
      }
    }

    // Update snapshot for next delta computation
    previousSnapshot = currentSnapshot;

    const result: AnalysisResult = {
      recommendations: storedRecs,
      token_usage: {
        input_tokens: totalInputTokens,
        output_tokens: totalOutputTokens,
        cache_read_tokens: totalCacheReadTokens,
        cache_creation_tokens: totalCacheCreationTokens,
      },
      model,
      turns,
      timestamp: new Date().toISOString(),
    };

    // Invoke callbacks after successful analysis
    callbacks?.onTokenUsage?.(result.token_usage);
    callbacks?.onAnalysisComplete?.('success');

    lastResult = result;
    log.info(
      `Analysis complete: ${storedRecs.length} new recommendations, ${turns} turns, ${totalInputTokens + totalOutputTokens} tokens`,
    );

    return result;
  }

  return {
    analyze,
    getLastResult: () => lastResult,
    get _client() {
      return client;
    },
    set _client(c: Anthropic) {
      client = c;
    },
  };
}
