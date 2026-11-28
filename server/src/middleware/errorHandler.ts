/** Centralised error handling: every error leaves the API in the same envelope. */
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { MulterError } from 'multer';
import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';
import { isProd } from '../config/env';
import { formatZodError } from './validate';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(new ApiError(404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.originalUrl} not found`));
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  let error: ApiError;

  if (err instanceof ApiError) error = err;
  else if (err instanceof ZodError) error = ApiError.validation('Validation failed', formatZodError(err));
  else if (err instanceof mongoose.Error.ValidationError) {
    error = ApiError.validation(
      'Validation failed',
      Object.values(err.errors).map((e) => ({ path: e.path, message: e.message })),
    );
  } else if (err instanceof mongoose.Error.CastError) error = ApiError.notFound(err.path === '_id' ? 'Resource' : err.path);
  else if (err instanceof MulterError) {
    error = new ApiError(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'UPLOAD_ERROR', err.message);
  } else if ((err as { code?: number })?.code === 11000) {
    const keys = Object.keys((err as { keyValue?: object }).keyValue ?? {});
    error = ApiError.conflict(`Duplicate value for ${keys.join(', ') || 'unique field'}`);
  } else if ((err as { type?: string })?.type === 'entity.parse.failed') {
    error = ApiError.badRequest('Malformed JSON body');
  } else if ((err as { type?: string })?.type === 'entity.too.large') {
    error = new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
  } else {
    error = new ApiError(500, 'INTERNAL_ERROR', isProd ? 'Something went wrong' : String((err as Error)?.message ?? err));
  }

  if (error.statusCode >= 500) logger.error({ err, path: req.originalUrl }, 'Unhandled error');
  else logger.debug({ code: error.code, path: req.originalUrl }, error.message);

  res.status(error.statusCode).json({
    success: false,
    error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) },
  });
}
