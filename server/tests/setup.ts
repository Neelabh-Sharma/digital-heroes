/**
 * Test bootstrap: every test FILE gets its own in-memory MongoDB replica set and its own
 * local storage directory, so test files can run in parallel without interfering.
 */
import os from 'os';
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'crypto';

process.env.NODE_ENV = 'test';
process.env.STORAGE_DRIVER = 'local';
process.env.LOCAL_STORAGE_DIR = path.join(os.tmpdir(), `dh-test-storage-${randomUUID()}`);
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY_TEST ?? 'sk_test_dummy_for_unit_tests';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret_for_unit_tests';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789abcdef';
process.env.FILE_URL_SECRET = 'test-file-secret-0123456789';

import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { beforeAll, afterAll } from 'vitest';

let rs: MongoMemoryReplSet;

beforeAll(async () => {
  rs = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(rs.getUri('dh-test'));
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
});

afterAll(async () => {
  await mongoose.disconnect();
  await rs?.stop();
  fs.rmSync(process.env.LOCAL_STORAGE_DIR!, { recursive: true, force: true });
});
