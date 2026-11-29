import { assertProductionConfig, env } from './config/env';
import { connectDatabase, disconnectDatabase } from './config/db';
import { createApp } from './app';
import { logger } from './utils/logger';
import { storage } from './services/storage.service';
import { startJobWorkers, stopJobWorkers } from './jobs';
// Register every background worker before recovery runs.
import './jobs/csvWorker';
import './services/pipeline.service';
import './services/proof.service';

async function main() {
  assertProductionConfig();
  await connectDatabase();
  await storage().ensureBuckets();

  if (env.SEED_ON_START || env.USE_MEMORY_DB) {
    const { seed } = await import('./scripts/seedData');
    await seed({ onlyIfEmpty: true });
  }

  startJobWorkers();
  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info(`Digital Heroes API listening on :${env.PORT} (${env.NODE_ENV}, storage=${storage().name})`);
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    server.close();
    await stopJobWorkers();
    await disconnectDatabase();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
