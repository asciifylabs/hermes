import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Track mock instances via hoisted array
const wsInstances = vi.hoisted(() => [] as any[]);

vi.mock('ws', async () => {
  const { EventEmitter } = await import('node:events');

  class MockWebSocket extends EventEmitter {
    static readonly OPEN = 1;
    static readonly CLOSED = 3;

    readyState = 3;
    url: string;
    options: Record<string, unknown>;

    constructor(url: string, options?: Record<string, unknown>) {
      super();
      this.url = url;
      this.options = options ?? {};
      wsInstances.push(this);
    }

    close(code?: number) {
      this.readyState = 3;
      this.emit('close', code ?? 1000, '');
    }

    simulateOpen() {
      this.readyState = 1;
      this.emit('open');
    }

    simulateMessage(data: string) {
      this.emit('message', Buffer.from(data));
    }

    simulateClose(code = 1006) {
      this.readyState = 3;
      this.emit('close', code, '');
    }
  }

  return { default: MockWebSocket, WebSocket: MockWebSocket };
});

import { createWebSocketListener } from '../listener.js';
import { EventBuffer } from '../event-buffer.js';
import { createEventRouter } from '../event-router.js';
import type { UnifiEvent } from '../types.js';

function makeCookieJar() {
  return {
    getCookieStringSync: vi.fn().mockReturnValue('TOKEN=abc123; CSRF=xyz'),
  };
}

describe('WebSocketListener', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    wsInstances.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('constructs correct WebSocket URL for unifi-os (with apiPrefix)', () => {
    const router = createEventRouter();
    const buffer = new EventBuffer<UnifiEvent>();

    createWebSocketListener({
      host: '192.168.1.1',
      port: 443,
      apiPrefix: '/proxy/network',
      site: 'default',
      cookieJar: makeCookieJar() as any,
      verifySsl: false,
      eventRouter: router,
      eventBuffer: buffer,
      refreshAuth: vi.fn(),
    }).start();

    expect(wsInstances.length).toBe(1);
    expect(wsInstances[0].url).toBe('wss://192.168.1.1:443/proxy/network/wss/s/default/events');
  });

  it('constructs correct WebSocket URL for self-hosted (no apiPrefix)', () => {
    const router = createEventRouter();
    const buffer = new EventBuffer<UnifiEvent>();

    createWebSocketListener({
      host: '10.0.0.1',
      port: 8443,
      apiPrefix: '',
      site: 'mysite',
      cookieJar: makeCookieJar() as any,
      verifySsl: true,
      eventRouter: router,
      eventBuffer: buffer,
      refreshAuth: vi.fn(),
    }).start();

    expect(wsInstances[0].url).toBe('wss://10.0.0.1:8443/wss/s/mysite/events');
  });

  it('passes cookie header from cookieJar', () => {
    const router = createEventRouter();
    const buffer = new EventBuffer<UnifiEvent>();
    const jar = makeCookieJar();

    createWebSocketListener({
      host: '192.168.1.1',
      port: 443,
      apiPrefix: '/proxy/network',
      site: 'default',
      cookieJar: jar as any,
      verifySsl: false,
      eventRouter: router,
      eventBuffer: buffer,
      refreshAuth: vi.fn(),
    }).start();

    expect(wsInstances[0].options.headers).toEqual(
      expect.objectContaining({ Cookie: 'TOKEN=abc123; CSRF=xyz' }),
    );
  });

  it('parses incoming messages and routes events', () => {
    const router = createEventRouter();
    const buffer = new EventBuffer<UnifiEvent>();
    const handler = vi.fn();
    router.on('EVT_AP_Lost', handler);

    createWebSocketListener({
      host: '192.168.1.1',
      port: 443,
      apiPrefix: '',
      site: 'default',
      cookieJar: makeCookieJar() as any,
      verifySsl: false,
      eventRouter: router,
      eventBuffer: buffer,
      refreshAuth: vi.fn(),
    }).start();

    const ws = wsInstances[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({
      meta: { rc: 'ok' },
      data: [{ key: 'EVT_AP_Lost', msg: 'AP went down' }],
    }));

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ key: 'EVT_AP_Lost' }));
  });

  it('reports connected status after open', () => {
    const router = createEventRouter();
    const buffer = new EventBuffer<UnifiEvent>();

    const listener = createWebSocketListener({
      host: '192.168.1.1',
      port: 443,
      apiPrefix: '',
      site: 'default',
      cookieJar: makeCookieJar() as any,
      verifySsl: false,
      eventRouter: router,
      eventBuffer: buffer,
      refreshAuth: vi.fn(),
    });

    listener.start();
    expect(listener.connected).toBe(false);

    wsInstances[0].simulateOpen();
    expect(listener.connected).toBe(true);
  });

  it('calls refreshAuth before reconnection attempt', async () => {
    const router = createEventRouter();
    const buffer = new EventBuffer<UnifiEvent>();
    const refreshAuth = vi.fn().mockResolvedValue(undefined);

    const listener = createWebSocketListener({
      host: '192.168.1.1',
      port: 443,
      apiPrefix: '',
      site: 'default',
      cookieJar: makeCookieJar() as any,
      verifySsl: false,
      eventRouter: router,
      eventBuffer: buffer,
      refreshAuth,
      backoff: { initialDelayMs: 100, maxDelayMs: 1000, factor: 2 },
    });

    listener.start();
    wsInstances[0].simulateOpen();
    wsInstances[0].simulateClose(1006);

    await vi.advanceTimersByTimeAsync(150);

    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(wsInstances.length).toBe(2);
  });

  it('implements exponential backoff (1s -> 2s -> 4s capped at max)', async () => {
    const router = createEventRouter();
    const buffer = new EventBuffer<UnifiEvent>();
    const refreshAuth = vi.fn().mockResolvedValue(undefined);

    const listener = createWebSocketListener({
      host: '192.168.1.1',
      port: 443,
      apiPrefix: '',
      site: 'default',
      cookieJar: makeCookieJar() as any,
      verifySsl: false,
      eventRouter: router,
      eventBuffer: buffer,
      refreshAuth,
      backoff: { initialDelayMs: 1000, maxDelayMs: 5000, factor: 2 },
    });

    listener.start();
    wsInstances[0].simulateOpen();

    // First disconnect -> 1s backoff
    wsInstances[0].simulateClose(1006);
    await vi.advanceTimersByTimeAsync(999);
    expect(wsInstances.length).toBe(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(wsInstances.length).toBe(2);

    // Second disconnect -> 2s backoff
    wsInstances[1].simulateClose(1006);
    await vi.advanceTimersByTimeAsync(1999);
    expect(wsInstances.length).toBe(2);
    await vi.advanceTimersByTimeAsync(100);
    expect(wsInstances.length).toBe(3);

    // Third disconnect -> 4s backoff
    wsInstances[2].simulateClose(1006);
    await vi.advanceTimersByTimeAsync(3999);
    expect(wsInstances.length).toBe(3);
    await vi.advanceTimersByTimeAsync(100);
    expect(wsInstances.length).toBe(4);

    listener.stop();
  });

  it('drains event buffer on reconnection', () => {
    const router = createEventRouter();
    const buffer = new EventBuffer<UnifiEvent>();
    const handler = vi.fn();
    router.on('EVT_AP_Lost', handler);

    buffer.push({ key: 'EVT_AP_Lost', msg: 'buffered event' });

    const listener = createWebSocketListener({
      host: '192.168.1.1',
      port: 443,
      apiPrefix: '',
      site: 'default',
      cookieJar: makeCookieJar() as any,
      verifySsl: false,
      eventRouter: router,
      eventBuffer: buffer,
      refreshAuth: vi.fn().mockResolvedValue(undefined),
      backoff: { initialDelayMs: 100, maxDelayMs: 1000, factor: 2 },
    });

    listener.start();
    wsInstances[0].simulateOpen();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(buffer.isEmpty).toBe(true);
  });

  it('stop() cleans up and closes socket', () => {
    const router = createEventRouter();
    const buffer = new EventBuffer<UnifiEvent>();

    const listener = createWebSocketListener({
      host: '192.168.1.1',
      port: 443,
      apiPrefix: '',
      site: 'default',
      cookieJar: makeCookieJar() as any,
      verifySsl: false,
      eventRouter: router,
      eventBuffer: buffer,
      refreshAuth: vi.fn(),
    });

    listener.start();
    wsInstances[0].simulateOpen();
    expect(listener.connected).toBe(true);

    listener.stop();
    expect(listener.connected).toBe(false);
  });

  it('does not reconnect after stop()', async () => {
    const router = createEventRouter();
    const buffer = new EventBuffer<UnifiEvent>();

    const listener = createWebSocketListener({
      host: '192.168.1.1',
      port: 443,
      apiPrefix: '',
      site: 'default',
      cookieJar: makeCookieJar() as any,
      verifySsl: false,
      eventRouter: router,
      eventBuffer: buffer,
      refreshAuth: vi.fn().mockResolvedValue(undefined),
      backoff: { initialDelayMs: 100, maxDelayMs: 1000, factor: 2 },
    });

    listener.start();
    wsInstances[0].simulateOpen();
    listener.stop();

    await vi.advanceTimersByTimeAsync(5000);
    expect(wsInstances.length).toBe(1);
  });
});
