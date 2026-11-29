/**
 * Deployment helper: npm run setup:supabase
 * Creates the private Supabase Storage buckets the API needs (idempotent) and prints their status.
 * Requires STORAGE_DRIVER=supabase, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 */
import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env';
import { BUCKETS, storage } from '../services/storage.service';

async function main() {
  if (env.STORAGE_DRIVER !== 'supabase') {
    throw new Error('STORAGE_DRIVER must be "supabase" to set up Supabase Storage (current: ' + env.STORAGE_DRIVER + ').');
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  }

  await storage().ensureBuckets();

  // Report the real state from Supabase rather than assuming success.
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.storage.listBuckets();
  if (error) throw new Error(`Could not list buckets: ${error.message}`);

  let problems = 0;
  // eslint-disable-next-line no-console
  console.log('Supabase Storage buckets:');
  for (const name of Object.values(BUCKETS)) {
    const b = data?.find((x) => x.name === name);
    const status = !b ? 'MISSING' : b.public ? 'PUBLIC (must be private!)' : 'ok (private)';
    if (!b || b.public) problems++;
    // eslint-disable-next-line no-console
    console.log(`  ${name.padEnd(12)} ${status}`);
  }
  if (problems) throw new Error(`${problems} bucket(s) need attention.`);
  // eslint-disable-next-line no-console
  console.log('All buckets present and private.');
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Supabase setup failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
