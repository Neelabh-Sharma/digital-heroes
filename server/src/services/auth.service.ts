/**
 * Authentication service.
 *  - bcrypt (bcryptjs, cost 12) password hashing
 *  - short-lived JWT access tokens (memory-only on the client)
 *  - opaque refresh tokens in an httpOnly cookie, stored hashed, rotated on every use;
 *    presenting an already-rotated token revokes the entire token family (theft detection)
 *  - password reset via single-use, hashed, 30-minute token delivered by email
 */
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { env } from '../config/env';
import { RefreshToken, User, type Role } from '../models';
import { signAccessToken } from '../middleware/auth';
import { ApiError } from '../utils/ApiError';
import { randomToken, sha256 } from '../utils/crypto';
import { notify } from './notification.service';
import { sendMail } from './email.service';

const BCRYPT_COST = 12;
const RESET_TTL_MS = 30 * 60 * 1000;

export const hashPassword = (pw: string) => bcrypt.hash(pw, BCRYPT_COST);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

interface ClientMeta {
  ip?: string;
  userAgent?: string;
}

function publicUser(u: { _id: unknown; email: string; name: string; role: string; company?: string | null; phone?: string | null; address?: unknown; notificationPrefs?: unknown; createdAt?: Date }) {
  return {
    id: String(u._id),
    email: u.email,
    name: u.name,
    role: u.role as Role,
    company: u.company ?? undefined,
    phone: u.phone ?? undefined,
    address: u.address,
    notificationPrefs: u.notificationPrefs,
    createdAt: u.createdAt,
  };
}
export type PublicUser = ReturnType<typeof publicUser>;

async function issueTokens(user: { _id: unknown; role: Role; email: string; name: string }, meta: ClientMeta, family: string = randomUUID()) {
  const refreshToken = randomToken();
  await RefreshToken.create({
    user: user._id,
    tokenHash: sha256(refreshToken),
    family,
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000),
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return { accessToken: signAccessToken(user), refreshToken };
}

export async function register(input: { name: string; email: string; password: string; company?: string; phone?: string }, meta: ClientMeta) {
  const exists = await User.exists({ email: input.email });
  if (exists) throw ApiError.conflict('An account with this email already exists');
  const user = await User.create({
    name: input.name,
    email: input.email,
    company: input.company,
    phone: input.phone,
    passwordHash: await hashPassword(input.password),
    role: 'customer', // self-registration can never create admins
    lastLoginAt: new Date(),
  });
  await notify({
    userId: user._id,
    type: 'welcome',
    title: 'Welcome to Digital Heroes',
    message: 'Your account is ready. Configure a product, design it in the browser and approve your proof online.',
    link: '/dashboard',
  });
  const tokens = await issueTokens(user as never, meta);
  return { user: publicUser(user), ...tokens };
}

export async function login(email: string, password: string, meta: ClientMeta) {
  const user = await User.findOne({ email }).select('+passwordHash');
  // Same error for unknown email and wrong password (no account enumeration).
  const valid = user ? await verifyPassword(password, user.passwordHash) : await bcrypt.compare(password, '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali');
  if (!user || !valid) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  if (!user.isActive) throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated');
  user.lastLoginAt = new Date();
  await user.save();
  const tokens = await issueTokens(user as never, meta);
  return { user: publicUser(user), ...tokens };
}

export async function refresh(token: string | undefined, meta: ClientMeta) {
  if (!token) throw new ApiError(401, 'NO_REFRESH_TOKEN', 'No session');
  const record = await RefreshToken.findOne({ tokenHash: sha256(token) });
  if (!record || record.expiresAt < new Date()) throw new ApiError(401, 'REFRESH_INVALID', 'Session expired');
  if (record.revokedAt) {
    // Reuse of a rotated/revoked token: assume theft, kill the whole family.
    await RefreshToken.updateMany({ family: record.family, revokedAt: null }, { revokedAt: new Date() });
    throw new ApiError(401, 'REFRESH_REUSED', 'Session invalidated, please sign in again');
  }
  const user = await User.findById(record.user);
  if (!user || !user.isActive) throw new ApiError(401, 'REFRESH_INVALID', 'Session expired');
  const tokens = await issueTokens(user as never, meta, record.family);
  record.revokedAt = new Date();
  record.replacedByHash = sha256(tokens.refreshToken);
  await record.save();
  return { user: publicUser(user), ...tokens };
}

export async function logout(token: string | undefined) {
  if (!token) return;
  await RefreshToken.updateOne({ tokenHash: sha256(token) }, { revokedAt: new Date() });
}

export async function me(userId: string) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User');
  return publicUser(user);
}

export async function updateProfile(userId: string, patch: Record<string, unknown>) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User');
  const { address, notificationPrefs, ...rest } = patch as { address?: object; notificationPrefs?: { email: boolean } };
  Object.assign(user, rest);
  if (address) user.set('address', { ...(user.toObject().address ?? {}), ...address });
  if (notificationPrefs) user.set('notificationPrefs', notificationPrefs);
  await user.save();
  return publicUser(user);
}

export async function forgotPassword(email: string) {
  const user = await User.findOne({ email, isActive: true });
  if (!user) return; // do not reveal whether the email exists
  const token = randomToken(32);
  user.passwordResetTokenHash = sha256(token);
  user.passwordResetExpires = new Date(Date.now() + RESET_TTL_MS);
  await user.save();
  const link = `${env.CLIENT_URL.replace(/\/$/, '')}/reset-password?token=${token}`;
  await sendMail(
    user.email,
    'Reset your Digital Heroes password',
    `Hi ${user.name},\n\nUse the link below to choose a new password. It expires in 30 minutes and can be used once.\n\n${link}\n\nIf you did not request this, you can ignore this email.`,
  );
  return token; // returned to callers inside the server only (tests); never sent in an HTTP response
}

export async function resetPassword(token: string, password: string) {
  const user = await User.findOne({
    passwordResetTokenHash: sha256(token),
    passwordResetExpires: { $gt: new Date() },
  }).select('+passwordResetTokenHash +passwordResetExpires');
  if (!user) throw new ApiError(400, 'RESET_INVALID', 'Reset link is invalid or has expired');
  user.passwordHash = await hashPassword(password);
  user.passwordResetTokenHash = undefined;
  user.passwordResetExpires = undefined;
  user.passwordChangedAt = new Date();
  await user.save();
  await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
}

export async function changePassword(userId: string, current: string, next: string) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw ApiError.notFound('User');
  if (!(await verifyPassword(current, user.passwordHash))) throw new ApiError(400, 'INVALID_PASSWORD', 'Current password is incorrect');
  user.passwordHash = await hashPassword(next);
  user.passwordChangedAt = new Date();
  await user.save();
  await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
  return issueTokens(user as never, {});
}
