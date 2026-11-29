/**
 * CLI: npm run seed [-- --reset] [-- --if-empty] [-- --no-demo-orders]
 *
 *   --reset           drop the whole database first (refused in production unless --force)
 *   --if-empty        do nothing when a catalogue already exists
 *   --no-demo-orders  skip the demo order history
 *
 * Without flags the seed is an idempotent upsert: catalogue records are updated by slug,
 * settings and users are only created when missing.
 */
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { isProd } from '../config/env';
import { seed } from './seedData';

async function main() {
  const args = new Set(process.argv.slice(2));
  const reset = args.has('--reset');
  if (reset && isProd && !args.has('--force')) {
    throw new Error('Refusing to --reset a production database. Re-run with --reset --force if you really mean it.');
  }

  await connectDatabase();
  try {
    if (reset) {
      // eslint-disable-next-line no-console
      console.log(`Dropping database "${mongoose.connection.name}"...`);
      await mongoose.connection.dropDatabase();
      await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
    }
    const summary = await seed({ onlyIfEmpty: args.has('--if-empty'), withDemoOrders: !args.has('--no-demo-orders') });
    // eslint-disable-next-line no-console
    console.log(summary.skipped ? 'Catalogue already present - nothing to do.' : `Seeded: ${JSON.stringify(summary)}`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
