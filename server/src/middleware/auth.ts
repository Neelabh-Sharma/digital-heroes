/**
 * Authentication & role-based access control.
 *  - authenticate: requires a valid JWT access token (Authorization: Bearer <token>)
 *  - optionalAuth: attaches req.user when a valid token is present (visitors pass through)
 *  - authorize(...roles): requires one of the given roles
 * Ownership checks (customers only touching their own records) are enforced in services via
 * `scopeToOwner` / `assertOwnerOrAdmin` from utils/ownership.ts.
 */
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';
import { User, type Role } from '../models';

export interface AuthUser {
  id: string;
  role: Role;
  email: string;
  name: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

interface AccessPayload {
  sub: string;
  role: Role;
  email: string;
  name: string;
  iat: number;
}

export function signAccessToken(user: { _id: unknown; role: Role; email: string; name: string }) {
  return jwt.sign({ role: user.role, email: user.email, name: user.name }, env.JWT_ACCESS_SECRET, {
    subject: String(user._id),
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
    issuer: 'digital-heroes',
  });
}

function readToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return null;
}

async function verify(token: string): Promise<AuthUser> {
  let payload: AccessPayload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { issuer: 'digital-heroes' }) as AccessPayload;
  } catch {
    throw new ApiError(401, 'TOKEN_INVALID', 'Access token is invalid or expired');
  }
  // Re-check the account on every request so deactivation / role changes / password resets apply immediately.
  const user = await User.findById(payload.sub).select('role email name isActive passwordChangedAt').lean();
  if (!user || !user.isActive) throw ApiError.unauthorized('Account is not active');
  if (user.passwordChangedAt && payload.iat * 1000 < new Date(user.passwordChangedAt).getTime() - 1000) {
    throw new ApiError(401, 'TOKEN_INVALID', 'Session expired after a password change');
  }
  return { id: String(user._id), role: user.role as Role, email: user.email, name: user.name };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = readToken(req);
  if (!token) return next(ApiError.unauthorized());
  try {
    req.user = await verify(token);
    next();
  } catch (e) {
    next(e);
  }
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = readToken(req);
  if (!token) return next();
  try {
    req.user = await verify(token);
  } catch {
    /* treat as visitor */
  }
  next();
}

export const authorize =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (!roles.includes(req.user.role)) return next(ApiError.forbidden());
    next();
  };

export const requireAdmin = [authenticate, authorize('admin')];
