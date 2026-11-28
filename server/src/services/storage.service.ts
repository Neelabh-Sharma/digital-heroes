/**
 * Private file storage abstraction.
 *
 *  - supabase (production): Supabase Storage private buckets, accessed ONLY server-side with the
 *    service-role key. Clients receive short-lived signed URLs, issued after authorization checks.
 *  - local (development/tests): files under LOCAL_STORAGE_DIR; "signed URLs" are HMAC-signed,
 *    expiring links served by routes/files.routes.ts. Refused in production by env.ts.
 *
 * All buckets are private. Nothing is ever uploaded with public access.
 */
import fs from 'fs/promises';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env';
import { hmac, safeEqual } from '../utils/crypto';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';

export const BUCKETS = {
  artwork: 'artwork', // customer uploads (originals + previews)
  designs: 'designs', // design thumbnails
  proofs: 'proofs', // proof previews / proof PDFs
  production: 'production', // print-ready files: orders/<OrderNumber>/<OrderID_ProductType_Date_Output>
  invoices: 'invoices',
  csv: 'csv', // CSV sources, VDP outputs & reports
} as const;
export type Bucket = (typeof BUCKETS)[keyof typeof BUCKETS];

export interface StoredObject {
  bucket: string;
  key: string;
  sizeBytes: number;
}

interface StorageDriver {
  readonly name: 'supabase' | 'local';
  put(bucket: string, key: string, body: Buffer, contentType: string): Promise<StoredObject>;
  get(bucket: string, key: string): Promise<Buffer>;
  signedUrl(bucket: string, key: string, ttlSeconds: number, downloadName?: string): Promise<string>;
  remove(bucket: string, keys: string[]): Promise<void>;
  ensureBuckets(): Promise<void>;
}

class SupabaseDriver implements StorageDriver {
  readonly name = 'supabase' as const;
  private client: SupabaseClient;
  constructor(url: string, serviceRoleKey: string) {
    this.client = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  async put(bucket: string, key: string, body: Buffer, contentType: string) {
    const { error } = await this.client.storage.from(bucket).upload(key, body, { contentType, upsert: true });
    if (error) throw new ApiError(502, 'STORAGE_ERROR', `Storage upload failed: ${error.message}`);
    return { bucket, key, sizeBytes: body.length };
  }
  async get(bucket: string, key: string) {
    const { data, error } = await this.client.storage.from(bucket).download(key);
    if (error || !data) throw new ApiError(404, 'FILE_NOT_FOUND', `Stored file not found: ${error?.message ?? key}`);
    return Buffer.from(await data.arrayBuffer());
  }
  async signedUrl(bucket: string, key: string, ttlSeconds: number, downloadName?: string) {
    const { data, error } = await this.client.storage
      .from(bucket)
      .createSignedUrl(key, ttlSeconds, downloadName ? { download: downloadName } : undefined);
    if (error || !data) throw new ApiError(502, 'STORAGE_ERROR', `Could not sign URL: ${error?.message}`);
    return data.signedUrl;
  }
  async remove(bucket: string, keys: string[]) {
    if (!keys.length) return;
    const { error } = await this.client.storage.from(bucket).remove(keys);
    if (error) logger.warn({ error }, 'Storage remove failed');
  }
  async ensureBuckets() {
    const { data: existing, error } = await this.client.storage.listBuckets();
    if (error) throw new Error(`Supabase listBuckets failed: ${error.message}`);
    for (const bucket of Object.values(BUCKETS)) {
      const found = existing?.find((b) => b.name === bucket);
      if (!found) {
        const { error: e } = await this.client.storage.createBucket(bucket, { public: false, fileSizeLimit: '50MB' });
        if (e && !/already exists/i.test(e.message)) throw new Error(`createBucket ${bucket}: ${e.message}`);
        logger.info({ bucket }, 'Created private Supabase bucket');
      } else if (found.public) {
        await this.client.storage.updateBucket(bucket, { public: false });
        logger.warn({ bucket }, 'Bucket was public - switched to private');
      }
    }
  }
}

class LocalDriver implements StorageDriver {
  readonly name = 'local' as const;
  constructor(private root: string) {}
  private resolve(bucket: string, key: string) {
    const p = path.resolve(this.root, bucket, key);
    if (!p.startsWith(path.resolve(this.root, bucket))) throw ApiError.badRequest('Invalid storage key');
    return p;
  }
  async put(bucket: string, key: string, body: Buffer) {
    const p = this.resolve(bucket, key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, body);
    return { bucket, key, sizeBytes: body.length };
  }
  async get(bucket: string, key: string) {
    try {
      return await fs.readFile(this.resolve(bucket, key));
    } catch {
      throw new ApiError(404, 'FILE_NOT_FOUND', 'Stored file not found');
    }
  }
  async signedUrl(bucket: string, key: string, ttlSeconds: number, downloadName?: string) {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const dl = downloadName ?? '';
    const sig = hmac(env.FILE_URL_SECRET, `${bucket}|${key}|${exp}|${dl}`);
    const qs = new URLSearchParams({ bucket, key, exp: String(exp), sig, ...(dl ? { dl } : {}) });
    return `/api/v1/files/local?${qs.toString()}`;
  }
  verifySignature(bucket: string, key: string, exp: number, sig: string, dl = '') {
    if (!exp || exp < Date.now() / 1000) return false;
    return safeEqual(hmac(env.FILE_URL_SECRET, `${bucket}|${key}|${exp}|${dl}`), sig);
  }
  async remove(bucket: string, keys: string[]) {
    await Promise.all(keys.map((k) => fs.rm(this.resolve(bucket, k), { force: true })));
  }
  async ensureBuckets() {
    await Promise.all(Object.values(BUCKETS).map((b) => fs.mkdir(path.resolve(this.root, b), { recursive: true })));
  }
}

let driver: StorageDriver | null = null;

export function storage(): StorageDriver {
  if (driver) return driver;
  if (env.STORAGE_DRIVER === 'supabase') {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('STORAGE_DRIVER=supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
    }
    driver = new SupabaseDriver(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  } else {
    driver = new LocalDriver(env.LOCAL_STORAGE_DIR);
  }
  return driver;
}

export function localDriver(): LocalDriver | null {
  const d = storage();
  return d instanceof LocalDriver ? d : null;
}

/** Signed URL with the configured TTL. Callers MUST have authorised the request first. */
export function signedUrl(ref: { bucket?: string | null; key?: string | null }, downloadName?: string, ttl = env.SIGNED_URL_TTL_SECONDS) {
  if (!ref.bucket || !ref.key) throw ApiError.notFound('File');
  return storage().signedUrl(ref.bucket, ref.key, ttl, downloadName);
}

/** For tests: reset the cached driver after changing env. */
export function resetStorageDriver() {
  driver = null;
}
