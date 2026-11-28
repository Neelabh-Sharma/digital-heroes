/**
 * Zod request validation. Parsed (coerced, stripped) values are written to `req.valid`
 * because Express 5 exposes req.query as a read-only getter.
 *
 *   router.post('/', validate({ body: createOrderSchema }), controller.create)
 *   const body = req.valid.body as z.infer<typeof createOrderSchema>
 */
import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import { ApiError } from '../utils/ApiError';

declare module 'express-serve-static-core' {
  interface Request {
    valid: { body?: any; query?: any; params?: any };
  }
}

export interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

export function formatZodError(err: ZodError) {
  return err.issues.map((i) => ({ path: i.path.join('.'), message: i.message, code: i.code }));
}

export const validate =
  (schemas: ValidationSchemas) => (req: Request, _res: Response, next: NextFunction) => {
    req.valid = req.valid ?? {};
    try {
      if (schemas.params) req.valid.params = schemas.params.parse(req.params);
      if (schemas.query) req.valid.query = schemas.query.parse(req.query);
      if (schemas.body) req.valid.body = schemas.body.parse(req.body ?? {});
      next();
    } catch (e) {
      if (e instanceof ZodError) return next(ApiError.validation('Request validation failed', formatZodError(e)));
      next(e);
    }
  };

/** Helper for parsing ad-hoc payloads inside services with the same error format. */
export function parseOrThrow<S extends ZodTypeAny>(schema: S, data: unknown): import('zod').infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) throw ApiError.validation('Validation failed', formatZodError(r.error));
  return r.data;
}
