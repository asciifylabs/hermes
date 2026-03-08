import pino from 'pino';
import type { DestinationStream } from 'pino';

export function createLogger(
  level: string,
  pretty: boolean,
  dest?: DestinationStream,
): pino.Logger {
  const options: pino.LoggerOptions = {
    level,
    redact: ['password', 'credentials', 'cookie', 'csrf_token'],
  };

  if (pretty) {
    return pino({
      ...options,
      transport: {
        target: 'pino-pretty',
        options: { colorize: true },
      },
    });
  }

  if (dest) {
    return pino(options, dest);
  }

  return pino(options);
}
