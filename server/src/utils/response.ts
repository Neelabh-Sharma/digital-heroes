/**
 * Consistent API envelope:
 *   success: { success: true, data, meta? }
 *   error:   { success: false, error: { code, message, details? } }
 */
import type { Response } from 'express';

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export function ok<T>(res: Response, data: T, meta?: Record<string, unknown>, status = 200) {
  return res.status(status).json({ success: true, data, ...(meta ? { meta } : {}) });
}

export function created<T>(res: Response, data: T) {
  return ok(res, data, undefined, 201);
}

export function paginated<T>(res: Response, data: T[], meta: PageMeta) {
  return res.status(200).json({ success: true, data, meta });
}

/** Parse ?page & ?limit with sane bounds. */
export function pageParams(query: Record<string, unknown>, defLimit = 20, maxLimit = 100) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number(query.limit) || defLimit));
  return { page, limit, skip: (page - 1) * limit };
}

export function pageMeta(page: number, limit: number, total: number): PageMeta {
  return { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) };
}
