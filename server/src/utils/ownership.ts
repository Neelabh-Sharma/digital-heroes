/**
 * Customer data isolation helpers. Every customer-facing query must go through one of these
 * so a customer can only ever read or mutate their own records. Admins bypass the scope.
 */
import { Types } from 'mongoose';
import type { AuthUser } from '../middleware/auth';
import { ApiError } from './ApiError';

/** Adds `{ [field]: userId }` to a Mongo filter for non-admins. */
export function scopeToOwner<T extends Record<string, unknown>>(user: AuthUser, filter: T, field = 'owner'): T {
  if (user.role === 'admin') return filter;
  return { ...filter, [field]: new Types.ObjectId(user.id) };
}

/**
 * Throws 404 (not 403) when a customer requests someone else's record, so record existence
 * is not leaked across accounts.
 */
export function assertOwnerOrAdmin(user: AuthUser, ownerId: unknown, resource = 'Resource') {
  if (user.role === 'admin') return;
  if (!ownerId || String(ownerId) !== user.id) throw ApiError.notFound(resource);
}

export function toObjectId(id: string, resource = 'Resource') {
  if (!Types.ObjectId.isValid(id)) throw ApiError.notFound(resource);
  return new Types.ObjectId(id);
}
