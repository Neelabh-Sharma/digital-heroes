/**
 * Admin console services: overview KPIs, archive, customers, user management, settings, audit log.
 * Order status changes go through pipeline.service (never written directly here).
 */
import { Types } from 'mongoose';
import { z } from 'zod';
import { AuditLog, DEFAULT_SETTINGS, Order, ORDER_STATUSES, RefreshToken, Setting, User, type OrderStatus } from '../models';
import type { AuthUser } from '../middleware/auth';
import { ApiError } from '../utils/ApiError';
import { audit } from './audit.service';
import { pageMeta } from '../utils/response';
import { toObjectId } from '../utils/ownership';

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

/** Settings owned by the orders/proofs module, merged over the store defaults. */
export const ORDER_SETTING_DEFAULTS: Record<string, unknown> = {
  /** On payment, move to ARTWORK and issue proof v1 for every item automatically. */
  autoIssueProofs: true,
  /** Invoice due date offset (days after issue). Orders are prepaid, so 0 by default. */
  invoiceDueDays: 0,
};

const ALL_DEFAULTS = (): Record<string, unknown> => ({ ...DEFAULT_SETTINGS, ...ORDER_SETTING_DEFAULTS });

/** Whitelisted, typed settings editable from the admin console. Unknown keys are rejected (strict). */
export const settingsPatchSchema = z
  .object({
    businessName: z.string().trim().min(1).max(120),
    supportEmail: z.string().trim().email().max(254),
    businessAddress: z.string().trim().min(1).max(500),
    gstin: z.string().trim().max(20),
    proofWatermark: z.string().trim().min(1).max(60),
    invoicePrefix: z.string().trim().regex(/^[A-Z0-9]{2,8}$/, 'Use 2-8 uppercase letters/digits'),
    orderPrefix: z.string().trim().regex(/^[A-Z0-9]{2,8}$/, 'Use 2-8 uppercase letters/digits'),
    autoIssueProofs: z.boolean(),
    invoiceDueDays: z.number().int().min(0).max(120),
  })
  .partial()
  .strict();
export const SETTINGS_KEYS = Object.keys(settingsPatchSchema.shape);

export async function getSetting<T = unknown>(key: string): Promise<T> {
  const doc = await Setting.findOne({ key }).lean();
  return (doc ? doc.value : ALL_DEFAULTS()[key]) as T;
}

export async function getSettings(): Promise<Record<string, unknown>> {
  const docs = await Setting.find({ key: { $in: SETTINGS_KEYS } }).lean();
  const defaults = ALL_DEFAULTS();
  const out: Record<string, unknown> = {};
  for (const k of SETTINGS_KEYS) out[k] = defaults[k];
  for (const d of docs) out[d.key] = d.value;
  return out;
}

export async function updateSettings(actor: AuthUser, patch: z.infer<typeof settingsPatchSchema>) {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
  for (const [key, value] of entries) {
    await Setting.updateOne({ key }, { $set: { value, updatedBy: actor.id } }, { upsert: true });
  }
  await audit({
    actor,
    action: 'settings.updated',
    entityType: 'Setting',
    summary: `Updated ${entries.map(([k]) => k).join(', ') || 'nothing'}`,
    meta: Object.fromEntries(entries),
  });
  return getSettings();
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

export async function overview() {
  const since = new Date(Date.now() - 30 * 86400_000);
  const [byStatus, archived, awaitingProof, readyForProduction, rev, customers, recent] = await Promise.all([
    Order.aggregate<{ _id: OrderStatus; count: number }>([
      { $match: { archivedAt: { $exists: false } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Order.countDocuments({ archivedAt: { $exists: true } }),
    Order.countDocuments({ status: 'PROOF', productionReady: false, archivedAt: { $exists: false } }),
    Order.countDocuments({ status: 'PROOF', productionReady: true, archivedAt: { $exists: false } }),
    Order.aggregate<{ revenue: number; orders: number }>([
      { $match: { paymentStatus: 'paid', status: { $ne: 'CANCELLED' }, paidAt: { $gte: since } } },
      { $group: { _id: null, revenue: { $sum: '$totals.total' }, orders: { $sum: 1 } } },
    ]),
    User.countDocuments({ role: 'customer' }),
    Order.find({}).sort({ createdAt: -1 }).limit(8).populate('customer', 'name email').lean(),
  ]);
  const counts = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0])) as Record<OrderStatus, number> & { archived: number };
  for (const s of byStatus) counts[s._id] = s.count;
  counts.archived = archived;
  return {
    counts,
    awaitingProof,
    readyForProduction,
    revenue30d: rev[0]?.revenue ?? 0,
    orders30d: rev[0]?.orders ?? 0,
    customers,
    recentOrders: recent,
  };
}

/* ------------------------------------------------------------------ */
/* Archive                                                             */
/* ------------------------------------------------------------------ */

export async function setArchived(actor: AuthUser, orderId: string, archived: boolean) {
  const order = await Order.findById(toObjectId(orderId, 'Order'));
  if (!order) throw ApiError.notFound('Order');
  if (archived) {
    if (order.status !== 'COMPLETED' && order.status !== 'CANCELLED') {
      throw new ApiError(409, 'ARCHIVE_NOT_ALLOWED', 'Only completed or cancelled orders can be archived');
    }
    if (order.archivedAt) throw ApiError.conflict('Order is already archived');
    order.archivedAt = new Date();
  } else {
    if (!order.archivedAt) throw ApiError.conflict('Order is not archived');
    order.archivedAt = undefined;
  }
  await order.save();
  await audit({
    actor,
    action: archived ? 'order.archived' : 'order.unarchived',
    entityType: 'Order',
    entityId: order._id,
    summary: `${order.orderNumber} ${archived ? 'archived' : 'restored from archive'}`,
  });
  return order.toObject();
}

/* ------------------------------------------------------------------ */
/* Customers & users                                                   */
/* ------------------------------------------------------------------ */

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function orderStatsFor(userIds: Types.ObjectId[]) {
  const rows = await Order.aggregate<{
    _id: Types.ObjectId;
    orders: number;
    paidOrders: number;
    totalSpent: number;
    lastOrderAt: Date;
    activeOrders: number;
  }>([
    { $match: { customer: { $in: userIds } } },
    {
      $group: {
        _id: '$customer',
        orders: { $sum: 1 },
        paidOrders: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, 1, 0] } },
        totalSpent: {
          $sum: {
            $cond: [{ $and: [{ $eq: ['$paymentStatus', 'paid'] }, { $ne: ['$status', 'CANCELLED'] }] }, '$totals.total', 0],
          },
        },
        activeOrders: { $sum: { $cond: [{ $in: ['$status', ['ORDER', 'ARTWORK', 'PROOF', 'PRODUCTION']] }, 1, 0] } },
        lastOrderAt: { $max: '$createdAt' },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
}

const emptyStats = { orders: 0, paidOrders: 0, totalSpent: 0, activeOrders: 0, lastOrderAt: null };

export async function listCustomers(query: { q?: string; page: number; limit: number; includeAdmins?: boolean }) {
  const filter: Record<string, unknown> = query.includeAdmins ? {} : { role: 'customer' };
  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { company: rx }];
  }
  const skip = (query.page - 1) * query.limit;
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).lean(),
    User.countDocuments(filter),
  ]);
  const stats = await orderStatsFor(users.map((u) => u._id));
  const data = users.map((u) => {
    const st = { ...emptyStats, ...stripId(stats.get(String(u._id))) };
    // Flat counters for list tables + the full stats object.
    return { ...publicUser(u), orderCount: st.orders, totalSpent: st.totalSpent, lastOrderAt: st.lastOrderAt, stats: st };
  });
  return { data, meta: pageMeta(query.page, query.limit, total) };
}

export async function getCustomer(id: string) {
  const user = await User.findById(toObjectId(id, 'Customer')).lean();
  if (!user) throw ApiError.notFound('Customer');
  const stats = await orderStatsFor([user._id]);
  const orders = await Order.find({ customer: user._id }).sort({ createdAt: -1 }).limit(50).lean();
  return { customer: publicUser(user), stats: { ...emptyStats, ...stripId(stats.get(String(user._id))) }, orders };
}

function stripId<T extends { _id?: unknown }>(o: T | undefined) {
  if (!o) return {};
  const { _id, ...rest } = o;
  return rest;
}

function publicUser(u: Record<string, any>) {
  return {
    _id: String(u._id),
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    company: u.company,
    phone: u.phone,
    address: u.address,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

export async function updateUser(actor: AuthUser, id: string, patch: { isActive?: boolean; role?: 'customer' | 'admin' }) {
  const userId = toObjectId(id, 'User');
  if (String(userId) === actor.id) {
    throw new ApiError(403, 'CANNOT_MODIFY_SELF', 'You cannot change your own role or activation status');
  }
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User');
  const before = { isActive: user.isActive, role: user.role };
  if (patch.isActive !== undefined) user.isActive = patch.isActive;
  if (patch.role !== undefined) user.role = patch.role;
  await user.save();
  // Deactivation or a role change ends existing sessions (access tokens are re-checked per request anyway).
  if (patch.isActive === false || (patch.role && patch.role !== before.role)) {
    await RefreshToken.updateMany({ user: user._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
  }
  await audit({
    actor,
    action: 'user.updated',
    entityType: 'User',
    entityId: user._id,
    summary: `${user.email}: ${JSON.stringify(before)} -> ${JSON.stringify({ isActive: user.isActive, role: user.role })}`,
    meta: { before, after: { isActive: user.isActive, role: user.role } },
  });
  return publicUser(user.toObject());
}

/* ------------------------------------------------------------------ */
/* Audit log                                                           */
/* ------------------------------------------------------------------ */

export async function listAuditLogs(query: {
  page: number;
  limit: number;
  action?: string;
  entityType?: string;
  entityId?: string;
  actor?: string;
}) {
  const filter: Record<string, unknown> = {};
  if (query.action) filter.action = new RegExp(`^${escapeRegex(query.action)}`);
  if (query.entityType) filter.entityType = query.entityType;
  if (query.entityId) filter.entityId = toObjectId(query.entityId);
  if (query.actor) filter.actor = toObjectId(query.actor);
  const skip = (query.page - 1) * query.limit;
  const [data, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).populate('actor', 'name email').lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { data, meta: pageMeta(query.page, query.limit, total) };
}
