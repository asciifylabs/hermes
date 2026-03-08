import { describe, it, expect, afterEach } from 'vitest';
import { createMetricsRegistry } from '../registry.js';
import { createMetricsServer, type MetricsServer } from '../server.js';

describe('createMetricsServer', () => {
  let server: MetricsServer | undefined;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = undefined;
    }
  });

  it('GET /metrics returns 200 with Prometheus content type', async () => {
    const { registry, metrics } = createMetricsRegistry();
    metrics.unifi_device_up.set(
      { device_name: 'test', device_mac: 'aa:bb:cc', device_type: 'uap', site: 'default' },
      1
    );
    server = await createMetricsServer(registry, 0); // port 0 = random available

    const res = await fetch(`http://127.0.0.1:${server.port}/metrics`);
    expect(res.status).toBe(200);
    const contentType = res.headers.get('content-type') ?? '';
    expect(contentType).toContain('text/plain');
    const body = await res.text();
    expect(body).toContain('unifi_device_up');
  });

  it('GET / returns 200 with health message', async () => {
    const { registry } = createMetricsRegistry();
    server = await createMetricsServer(registry, 0);

    const res = await fetch(`http://127.0.0.1:${server.port}/`);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('UniFi Sentinel');
  });

  it('GET /unknown returns 404', async () => {
    const { registry } = createMetricsRegistry();
    server = await createMetricsServer(registry, 0);

    const res = await fetch(`http://127.0.0.1:${server.port}/unknown`);
    expect(res.status).toBe(404);
  });

  it('server listens on configured port', async () => {
    const { registry } = createMetricsRegistry();
    server = await createMetricsServer(registry, 0);

    expect(server.port).toBeGreaterThan(0);
    const res = await fetch(`http://127.0.0.1:${server.port}/`);
    expect(res.status).toBe(200);
  });

  it('close() shuts down cleanly', async () => {
    const { registry } = createMetricsRegistry();
    server = await createMetricsServer(registry, 0);
    const port = server.port;

    await server.close();
    server = undefined;

    // Connection should be refused after close
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
  });
});
