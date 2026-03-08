import http from 'node:http';
import type { Registry } from 'prom-client';

export interface MetricsServer {
  close(): Promise<void>;
  readonly port: number;
}

interface Logger {
  info(msg: string, ...args: unknown[]): void;
  error(msg: string, ...args: unknown[]): void;
}

const nullLogger: Logger = { info: () => {}, error: () => {} };

export function createMetricsServer(
  registry: Registry,
  port: number,
  logger?: Logger
): Promise<MetricsServer> {
  const log = logger ?? nullLogger;

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        if (req.method === 'GET' && req.url === '/metrics') {
          const output = await registry.metrics();
          res.writeHead(200, { 'Content-Type': registry.contentType });
          res.end(output);
        } else if (req.method === 'GET' && req.url === '/') {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end('UniFi Sentinel metrics server\n');
        } else {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('Not Found\n');
        }
      } catch (err) {
        log.error('Error handling metrics request', err);
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Internal Server Error\n');
      }
    });

    server.on('error', reject);

    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      log.info(`Metrics server listening on port ${actualPort}`);

      resolve({
        get port() {
          return actualPort;
        },
        close(): Promise<void> {
          return new Promise((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          });
        },
      });
    });
  });
}
