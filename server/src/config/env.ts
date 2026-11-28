/**
 * Centralised, validated environment configuration.
 * Every runtime setting is read here once; the rest of the codebase imports `env`.
 * Startup fails fast (with a readable message) when required production values are missing.
 */
import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  /** Public URL of the React app (used for Stripe return URLs, email links, CORS). */
  CLIENT_URL: z.string().default('http://localhost:5173'),
  /** Comma-separated extra allowed CORS origins. */
  CORS_ORIGINS: z.string().optional(),
  /** Public URL of this API (used for local signed file URLs). */
  API_URL: z.string().default('http://localhost:4000'),

  MONGODB_URI: z.string().optional(),
  USE_MEMORY_DB: bool,

  JWT_ACCESS_SECRET: z.string().min(16).default('dev-access-secret-change-me-0123456789'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(14),
  /** 'lax' when the client proxies /api through its own origin (recommended); 'none' for direct cross-site calls. */
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  /** Number of reverse proxies in front of Express (Render/Vercel) for correct req.ip. */
  TRUST_PROXY: z.coerce.number().default(1),

  STORAGE_DRIVER: z.enum(['supabase', 'local']).default('local'),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  LOCAL_STORAGE_DIR: z.string().default(path.resolve(__dirname, '../../.storage')),
  FILE_URL_SECRET: z.string().default('dev-file-url-secret-change-me'),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().default(300),

  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  CURRENCY: z.string().default('inr'),

  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('Digital Heroes <no-reply@digitalheroes.local>'),

  SEED_ON_START: bool,
  LOG_LEVEL: z.string().default('info'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

/** Hard production guards: never run production on dev fallbacks. */
export function assertProductionConfig(): void {
  if (!isProd) return;
  const problems: string[] = [];
  if (!env.MONGODB_URI) problems.push('MONGODB_URI is required in production');
  if (env.USE_MEMORY_DB) problems.push('USE_MEMORY_DB must be false in production');
  if (env.STORAGE_DRIVER !== 'supabase') problems.push('STORAGE_DRIVER must be "supabase" in production');
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) problems.push('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  if (env.JWT_ACCESS_SECRET.startsWith('dev-')) problems.push('JWT_ACCESS_SECRET must be set to a strong secret');
  if (env.FILE_URL_SECRET.startsWith('dev-')) problems.push('FILE_URL_SECRET must be set to a strong secret');
  if (problems.length) {
    // eslint-disable-next-line no-console
    console.error('Production configuration errors:\n - ' + problems.join('\n - '));
    process.exit(1);
  }
}

export const allowedOrigins = (): string[] =>
  [env.CLIENT_URL, ...(env.CORS_ORIGINS ? env.CORS_ORIGINS.split(',') : [])]
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
