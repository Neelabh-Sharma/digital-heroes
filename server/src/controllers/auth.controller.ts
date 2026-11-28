import type { CookieOptions, Request, Response } from 'express';
import { env, isProd } from '../config/env';
import * as auth from '../services/auth.service';
import { ok, created } from '../utils/response';
import { ApiError } from '../utils/ApiError';
import { audit } from '../services/audit.service';

export const REFRESH_COOKIE = 'dh_rt';

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/v1/auth',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86400_000,
  };
}

const meta = (req: Request) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

function setSession(res: Response, refreshToken: string) {
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions());
}

export async function register(req: Request, res: Response) {
  const r = await auth.register(req.valid.body, meta(req));
  setSession(res, r.refreshToken);
  await audit({ actor: { id: r.user.id, role: 'customer' }, action: 'auth.register', entityType: 'User', entityId: r.user.id, req });
  return created(res, { user: r.user, accessToken: r.accessToken });
}

export async function login(req: Request, res: Response) {
  const { email, password } = req.valid.body;
  const r = await auth.login(email, password, meta(req));
  setSession(res, r.refreshToken);
  await audit({ actor: { id: r.user.id, role: r.user.role }, action: 'auth.login', entityType: 'User', entityId: r.user.id, req });
  return ok(res, { user: r.user, accessToken: r.accessToken });
}

export async function refresh(req: Request, res: Response) {
  // CSRF mitigation: a custom header cannot be sent cross-origin without passing CORS.
  if (req.headers['x-dh-client'] !== 'web') throw ApiError.forbidden('Missing client header');
  try {
    const r = await auth.refresh(req.cookies?.[REFRESH_COOKIE], meta(req));
    setSession(res, r.refreshToken);
    return ok(res, { user: r.user, accessToken: r.accessToken });
  } catch (e) {
    res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(), maxAge: undefined });
    throw e;
  }
}

export async function logout(req: Request, res: Response) {
  await auth.logout(req.cookies?.[REFRESH_COOKIE]);
  res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(), maxAge: undefined });
  return ok(res, { loggedOut: true });
}

export async function me(req: Request, res: Response) {
  return ok(res, await auth.me(req.user!.id));
}

export async function updateProfile(req: Request, res: Response) {
  return ok(res, await auth.updateProfile(req.user!.id, req.valid.body));
}

export async function forgotPassword(req: Request, res: Response) {
  await auth.forgotPassword(req.valid.body.email);
  return ok(res, { message: 'If an account exists for that email, a reset link has been sent.' });
}

export async function resetPassword(req: Request, res: Response) {
  await auth.resetPassword(req.valid.body.token, req.valid.body.password);
  return ok(res, { message: 'Password updated. Please sign in.' });
}

export async function changePassword(req: Request, res: Response) {
  const tokens = await auth.changePassword(req.user!.id, req.valid.body.currentPassword, req.valid.body.newPassword);
  setSession(res, tokens.refreshToken);
  await audit({ actor: req.user, action: 'auth.password_changed', entityType: 'User', entityId: req.user!.id, req });
  return ok(res, { accessToken: tokens.accessToken });
}
