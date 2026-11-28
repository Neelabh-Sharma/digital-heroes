import rateLimit from 'express-rate-limit';
import { isTest } from '../config/env';

const common = { standardHeaders: 'draft-7' as const, legacyHeaders: false, skip: () => isTest };
const message = (msg: string) => ({ success: false, error: { code: 'RATE_LIMITED', message: msg } });

/** General API budget per IP. */
export const apiLimiter = rateLimit({ ...common, windowMs: 15 * 60 * 1000, limit: 1000, message: message('Too many requests, slow down') });

/** Brute-force protection for credential endpoints. */
export const authLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: message('Too many authentication attempts, try again in 15 minutes'),
});

/** Uploads and heavy generation endpoints. */
export const heavyLimiter = rateLimit({ ...common, windowMs: 10 * 60 * 1000, limit: 120, message: message('Too many file operations, try again shortly') });
