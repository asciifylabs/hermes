import WebSocket from 'ws';
import type { CookieJar } from 'tough-cookie';
import type pino from 'pino';
import type { EventRouter } from './event-router.js';
import type { EventBuffer } from './event-buffer.js';
import type { UnifiEvent } from './types.js';
import { UnifiEventMessageSchema } from './types.js';

export interface WebSocketListenerOptions {
  host: string;
  port: number;
  apiPrefix: string;
  site: string;
  cookieJar: CookieJar;
  verifySsl: boolean;
  eventRouter: EventRouter;
  eventBuffer: EventBuffer<UnifiEvent>;
  refreshAuth: () => Promise<void>;
  logger?: pino.Logger;
  backoff?: {
    initialDelayMs?: number;
    maxDelayMs?: number;
    factor?: number;
  };
}

export interface WebSocketListener {
  start(): void;
  stop(): void;
  readonly connected: boolean;
}

export function createWebSocketListener(opts: WebSocketListenerOptions): WebSocketListener {
  const {
    host,
    port,
    apiPrefix,
    site,
    cookieJar,
    verifySsl,
    eventRouter,
    eventBuffer,
    refreshAuth,
    logger,
  } = opts;

  const log = logger?.child({ component: 'ws-listener' });

  const initialDelayMs = opts.backoff?.initialDelayMs ?? 1000;
  const maxDelayMs = opts.backoff?.maxDelayMs ?? 60000;
  const factor = opts.backoff?.factor ?? 2;

  let ws: WebSocket | null = null;
  let connected = false;
  let stopped = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let currentDelay = initialDelayMs;

  function buildUrl(): string {
    return `wss://${host}:${port}${apiPrefix}/wss/s/${site}/events`;
  }

  function getCookies(): string {
    return cookieJar.getCookieStringSync(`https://${host}:${port}`);
  }

  function drainBuffer(): void {
    const events = eventBuffer.drain();
    for (const event of events) {
      try {
        eventRouter.route(event);
      } catch (err) {
        log?.error({ err, eventKey: event.key }, 'Error routing buffered event');
      }
    }
  }

  function handleMessage(data: WebSocket.RawData): void {
    try {
      const raw = JSON.parse(data.toString());
      const parsed = UnifiEventMessageSchema.safeParse(raw);

      if (!parsed.success) {
        log?.warn({ error: parsed.error }, 'Failed to parse WebSocket message');
        return;
      }

      for (const event of parsed.data.data) {
        eventRouter.route(event);
      }
    } catch (err) {
      log?.error({ err }, 'Error processing WebSocket message');
    }
  }

  function connect(): void {
    const url = buildUrl();
    const cookies = getCookies();

    log?.info({ url }, 'Connecting to WebSocket');

    ws = new WebSocket(url, {
      headers: { Cookie: cookies },
      rejectUnauthorized: verifySsl,
    });

    ws.on('open', () => {
      connected = true;
      currentDelay = initialDelayMs;
      log?.info('WebSocket connected');
      drainBuffer();
    });

    ws.on('message', handleMessage);

    ws.on('close', (code: number) => {
      connected = false;
      log?.warn({ code }, 'WebSocket closed');
      scheduleReconnect();
    });

    ws.on('error', (err: Error) => {
      connected = false;
      log?.error({ err }, 'WebSocket error');
      // 'close' will fire after 'error', so reconnect is handled there
    });
  }

  function scheduleReconnect(): void {
    if (stopped) return;

    log?.info({ delayMs: currentDelay }, 'Scheduling reconnect');

    reconnectTimer = setTimeout(async () => {
      if (stopped) return;

      try {
        await refreshAuth();
      } catch (err) {
        log?.error({ err }, 'Failed to refresh auth before reconnect');
      }

      if (!stopped) {
        connect();
        currentDelay = Math.min(currentDelay * factor, maxDelayMs);
      }
    }, currentDelay);
  }

  function start(): void {
    stopped = false;
    connect();
  }

  function stop(): void {
    stopped = true;

    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    if (ws) {
      // Remove listeners to prevent reconnect on close
      ws.removeAllListeners('close');
      ws.removeAllListeners('error');
      ws.close(1000);
      ws = null;
    }

    connected = false;
  }

  return {
    start,
    stop,
    get connected() { return connected; },
  };
}
