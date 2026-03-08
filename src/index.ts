import pino from 'pino';
import { loadConfig } from './config/loader.js';
import { getEffectiveSites } from './config/schema.js';
import { createPipeline } from './pipeline/pipeline.js';

export async function main(): Promise<void> {
  const config = loadConfig(process.env.SENTINEL_CONFIG ?? './config.yaml');
  const logger = pino({ level: config.logging.level });

  const pipeline = createPipeline(config, logger);

  const shutdown = async () => {
    logger.info('shutting down...');
    await pipeline.stop();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await pipeline.start();
  logger.info({ sites: getEffectiveSites(config), metricsPort: pipeline.status.metricsPort }, 'UniFi Sentinel started');
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
