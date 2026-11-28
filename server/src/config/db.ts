/**
 * MongoDB connection. Production uses MongoDB Atlas via MONGODB_URI.
 * For local development without Atlas credentials, USE_MEMORY_DB=true starts an
 * ephemeral mongodb-memory-server instance (never allowed in production — see env.ts).
 */
import mongoose from 'mongoose';
import { env, isProd } from './env';
import { logger } from '../utils/logger';

let memoryServer: { stop: () => Promise<boolean>; getUri: () => string } | null = null;

export async function connectDatabase(uri?: string): Promise<string> {
  let target = uri ?? env.MONGODB_URI;
  if (!target || env.USE_MEMORY_DB) {
    if (isProd) throw new Error('MONGODB_URI is required in production');
    // Lazy import so production bundles never load the dev dependency.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { MongoMemoryReplSet } = require('mongodb-memory-server');
    const rs = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    memoryServer = rs;
    target = rs.getUri('digital-heroes');
    logger.warn('Using in-memory MongoDB (development only). Data is lost on restart.');
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(target!, { autoIndex: true, serverSelectionTimeoutMS: 15000 });
  logger.info({ host: mongoose.connection.host }, 'MongoDB connected');
  return target!;
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
  memoryServer = null;
}
