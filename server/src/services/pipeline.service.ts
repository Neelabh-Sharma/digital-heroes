/**
 * Order production pipeline - the ONLY place order.status may change.
 *
 *   QUOTE -> ORDER -> ARTWORK -> PROOF -> PRODUCTION -> COMPLETED
 *   CANCELLED: from QUOTE (customer/admin) or from any other non-completed status (admin)
 *
 * Every transition is checked against an explicit allowed-transition map (per actor role) and
 * per-target guards, applied with an optimistic `{ _id, status: from }` update (so two concurrent
 * transitions can never both win), and recorded in statusHistory + the audit log, with a
 * customer notification (+ email when opted in).
 */
import mongoose, { type ClientSession, Types } from 'mongoose';
import { Order, OrderItem, type OrderStatus, ORDER_STATUSES } from '../models';
import { ApiError } from '../utils/ApiError';
import { audit } from './audit.service';
import { notify, notifyAdmins, type NotificationType } from './notification.service';
import { enqueue, registerJob } from '../jobs';
import { generateProductionFiles } from './production.service';
import { logger } from '../utils/logger';

export type ActorRole = 'customer' | 'admin' | 'system';

/** Who triggers a transition. System actions may carry the id of the user whose action caused them. */
export interface PipelineActor {
  id?: string;
  role: ActorRole;
  name?: string;
  email?: string;
}

export const SYSTEM_ACTOR: PipelineActor = { role: 'system' };

/** System actor acting "because of" a user action (e.g. a customer's change request moves the order). */
export const systemOnBehalfOf = (userId?: string): PipelineActor => ({ role: 'system', id: userId });

interface Rule {
  to: OrderStatus;
  roles: ActorRole[];
}

/**
 * Allowed transitions. Anything not listed is illegal (409 ILLEGAL_TRANSITION).
 * QUOTE -> ORDER is reserved for the system (Stripe webhook): a redirect or an admin click can never
 * mark an order as paid.
 */
export const TRANSITIONS: Record<OrderStatus, Rule[]> = {
  QUOTE: [
    { to: 'ORDER', roles: ['system'] },
    { to: 'CANCELLED', roles: ['customer', 'admin'] },
  ],
  ORDER: [
    { to: 'ARTWORK', roles: ['admin', 'system'] },
    { to: 'CANCELLED', roles: ['admin'] },
  ],
  ARTWORK: [
    { to: 'PROOF', roles: ['admin', 'system'] },
    { to: 'CANCELLED', roles: ['admin'] },
  ],
  PROOF: [
    { to: 'ARTWORK', roles: ['admin', 'system'] },
    { to: 'PRODUCTION', roles: ['admin'] },
    { to: 'CANCELLED', roles: ['admin'] },
  ],
  PRODUCTION: [
    { to: 'COMPLETED', roles: ['admin'] },
    { to: 'CANCELLED', roles: ['admin'] },
  ],
  COMPLETED: [],
  CANCELLED: [],
};

export function isOrderStatus(s: unknown): s is OrderStatus {
  return typeof s === 'string' && (ORDER_STATUSES as readonly string[]).includes(s);
}

type OrderLike = { status: string; paymentStatus?: string | null; productionReady?: boolean | null };

/** Cheap guards that only need the order document (used for `allowedTransitions`). */
function syncGuard(order: OrderLike, to: OrderStatus): { code: string; message: string } | null {
  if ((to === 'ORDER' || to === 'ARTWORK') && order.paymentStatus !== 'paid') {
    return { code: 'PAYMENT_REQUIRED', message: 'The order has not been paid' };
  }
  if (to === 'PRODUCTION' && !order.productionReady) {
    return { code: 'PRODUCTION_NOT_READY', message: 'Every item needs an approved proof before production' };
  }
  return null;
}

/** Full guards (may read order items). */
async function guard(order: OrderLike & { _id: unknown }, to: OrderStatus, session: ClientSession | null) {
  const quick = syncGuard(order, to);
  if (quick) return quick;
  if (to === 'PROOF' || to === 'PRODUCTION') {
    const items = await OrderItem.find({ order: order._id }).select('proofState approvedProofVersion lineNumber').session(session).lean();
    if (!items.length) return { code: 'NO_ITEMS', message: 'Order has no items' };
    if (to === 'PROOF') {
      const missing = items.filter((i) => i.proofState !== 'pending' && i.proofState !== 'approved');
      if (missing.length) {
        return {
          code: 'PROOFS_NOT_ISSUED',
          message: `Issue a proof for every item first (missing: line ${missing.map((i) => i.lineNumber).join(', ')})`,
        };
      }
    }
    if (to === 'PRODUCTION') {
      const unapproved = items.filter((i) => i.proofState !== 'approved' || !i.approvedProofVersion);
      if (unapproved.length) {
        return {
          code: 'PRODUCTION_NOT_READY',
          message: `Every item needs an approved proof before production (pending: line ${unapproved.map((i) => i.lineNumber).join(', ')})`,
        };
      }
    }
  }
  return null;
}

/** Next statuses the given role may move this order to (guards evaluated on the order fields). */
export function allowedTransitions(order: OrderLike, actorRole: ActorRole): OrderStatus[] {
  const from = order.status as OrderStatus;
  return (TRANSITIONS[from] ?? []).filter((r) => r.roles.includes(actorRole) && !syncGuard(order, r.to)).map((r) => r.to);
}

const COPY: Record<OrderStatus, { type: NotificationType; title: (n: string) => string; message: (n: string, from: OrderStatus | null) => string }> = {
  QUOTE: { type: 'status_changed', title: (n) => `Order ${n} saved`, message: () => 'Your quote has been saved.' },
  ORDER: {
    type: 'payment_received',
    title: (n) => `Payment received - order ${n} confirmed`,
    message: (n) => `Thank you! We have received your payment for ${n}. Your invoice is available in your dashboard.`,
  },
  ARTWORK: {
    type: 'status_changed',
    title: (n) => `Order ${n}: artwork in progress`,
    message: (_n, from) =>
      from === 'PROOF'
        ? 'We are revising your artwork based on your feedback. A new proof will follow.'
        : 'Our studio is preparing your artwork for proofing.',
  },
  PROOF: {
    type: 'proof_ready',
    title: (n) => `Order ${n}: proof ready for review`,
    message: () => 'Your proof is ready. Please review and approve it (or request changes) so we can start production.',
  },
  PRODUCTION: {
    type: 'status_changed',
    title: (n) => `Order ${n} is in production`,
    message: () => 'Your approved artwork is now being printed.',
  },
  COMPLETED: {
    type: 'order_completed',
    title: (n) => `Order ${n} completed`,
    message: () => 'Your order is complete and ready for dispatch / collection. Thank you for choosing Digital Heroes!',
  },
  CANCELLED: {
    type: 'status_changed',
    title: (n) => `Order ${n} cancelled`,
    message: () => 'Your order has been cancelled. Contact us if you have any questions.',
  },
};

export interface TransitionOptions {
  /** Run inside an existing transaction. Requires `afterCommit` so side effects run only after commit. */
  session?: ClientSession;
  /** Side effects (audit / notifications) are pushed here instead of being executed immediately. */
  afterCommit?: (() => Promise<void>)[];
  /** In-app notification only, no email (used for instantaneous intermediate steps). */
  quiet?: boolean;
  req?: import('express').Request;
}

/**
 * Move an order to `to`. Throws:
 *  409 ILLEGAL_TRANSITION   - not in the map
 *  403 TRANSITION_FORBIDDEN - the actor's role may not perform it
 *  409 <guard code>         - e.g. PRODUCTION_NOT_READY, PROOFS_NOT_ISSUED, PAYMENT_REQUIRED
 *  409 CONFLICT             - the order changed concurrently
 */
export async function transition(orderId: unknown, to: OrderStatus, actor: PipelineActor, note?: string, opts: TransitionOptions = {}) {
  const session = opts.session ?? null;
  if (session && !opts.afterCommit) throw new Error('transition(): afterCommit is required when a session is given');
  if (!isOrderStatus(to)) throw ApiError.validation(`Unknown status ${String(to)}`);
  const order = await Order.findById(orderId).session(session);
  if (!order) throw ApiError.notFound('Order');
  const from = order.status as OrderStatus;

  const rule = TRANSITIONS[from].find((r) => r.to === to);
  if (!rule) {
    throw new ApiError(409, 'ILLEGAL_TRANSITION', `An order cannot move from ${from} to ${to}`, {
      from,
      to,
      allowed: TRANSITIONS[from].map((r) => r.to),
    });
  }
  if (!rule.roles.includes(actor.role)) {
    throw new ApiError(403, 'TRANSITION_FORBIDDEN', `A ${actor.role} cannot move an order from ${from} to ${to}`);
  }
  const blocked = await guard(order, to, session);
  if (blocked) throw new ApiError(409, blocked.code, blocked.message);

  const now = new Date();
  const set: Record<string, unknown> = { status: to };
  if (to === 'COMPLETED') set.completedAt = now;
  if (to === 'CANCELLED') set.cancelledAt = now;
  const entry = {
    from,
    to,
    by: actor.id && Types.ObjectId.isValid(actor.id) ? new Types.ObjectId(actor.id) : undefined,
    byRole: actor.role,
    note: note?.slice(0, 500),
    at: now,
  };
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: from },
    { $set: set, $push: { statusHistory: entry } },
    { new: true, session },
  );
  if (!updated) throw ApiError.conflict('The order was updated by someone else - reload and try again');

  const effects = async () => {
    await audit({
      actor: actor.id ? { id: actor.id, role: actor.role } : null,
      action: 'order.status_changed',
      entityType: 'Order',
      entityId: updated._id,
      summary: `${updated.orderNumber}: ${from} -> ${to}`,
      meta: { from, to, note },
      req: opts.req,
    });
    const copy = COPY[to];
    await notify({
      userId: updated.customer,
      type: copy.type,
      title: copy.title(updated.orderNumber),
      message: note && actor.role === 'admin' ? `${copy.message(updated.orderNumber, from)}\n\nNote from our team: ${note}` : copy.message(updated.orderNumber, from),
      link: `/dashboard/orders/${updated._id}`,
      meta: { orderId: String(updated._id), from, to },
      email: !opts.quiet,
    });
  };
  if (opts.afterCommit) opts.afterCommit.push(effects);
  else await effects();
  return updated;
}

/* ------------------------------------------------------------------ */
/* Production readiness + background production-file generation        */
/* ------------------------------------------------------------------ */

export const PRODUCTION_JOB = 'orders.generateProductionFiles';

registerJob(
  PRODUCTION_JOB,
  async (payload: { itemId: string }) => {
    try {
      await generateProductionFiles(payload.itemId, null);
    } catch (err) {
      // Never crash the worker: log, audit and tell the studio so they can regenerate manually.
      logger.error({ err, itemId: payload.itemId }, 'Production file generation failed');
      await audit({
        actor: null,
        action: 'production.generation_failed',
        entityType: 'OrderItem',
        entityId: payload.itemId,
        summary: (err as Error).message,
      });
      const item = await OrderItem.findById(payload.itemId).select('order lineNumber').lean();
      const order = item ? await Order.findById(item.order).select('orderNumber').lean() : null;
      await notifyAdmins({
        type: 'system',
        title: `Production files failed${order ? ` for ${order.orderNumber}` : ''}`,
        message: `Automatic generation failed for line ${item?.lineNumber ?? '?'}: ${(err as Error).message}. Regenerate from the production screen.`,
        link: order ? `/admin/orders/${item!.order}` : undefined,
        email: false,
      });
    }
  },
  {
    concurrency: 2,
    // After a restart, regenerate files for approved items of production-ready orders that never got them.
    recover: async () => {
      const orders = await Order.find({ productionReady: true, status: { $in: ['PROOF', 'PRODUCTION'] } }).select('_id').lean();
      if (!orders.length) return;
      const items = await OrderItem.find({
        order: { $in: orders.map((o) => o._id) },
        proofState: 'approved',
        productionFilesGeneratedAt: { $exists: false },
      })
        .select('_id')
        .lean();
      for (const it of items) enqueue(PRODUCTION_JOB, { itemId: String(it._id) });
    },
  },
);

/** Queue production-file generation for every approved item of an order (background, failures logged). */
export async function enqueueProductionFiles(orderId: unknown) {
  const items = await OrderItem.find({ order: orderId, proofState: 'approved' }).select('_id').lean();
  for (const it of items) enqueue(PRODUCTION_JOB, { itemId: String(it._id) });
  return items.length;
}

/**
 * Recalculate `order.productionReady` (true iff every item has an approved proof version).
 * When it flips to true, production files are generated in the background and admins are told.
 */
export async function recomputeProductionReady(orderId: unknown, opts: { enqueue?: boolean } = {}) {
  const order = await Order.findById(orderId).select('productionReady orderNumber status').lean();
  if (!order) throw ApiError.notFound('Order');
  const items = await OrderItem.find({ order: order._id }).select('proofState approvedProofVersion').lean();
  const ready = items.length > 0 && items.every((i) => i.proofState === 'approved' && !!i.approvedProofVersion);
  const changed = ready !== !!order.productionReady;
  if (changed) {
    await Order.updateOne({ _id: order._id }, { $set: { productionReady: ready } });
    if (ready) {
      await audit({
        actor: null,
        action: 'order.production_ready',
        entityType: 'Order',
        entityId: order._id,
        summary: `${order.orderNumber}: all proofs approved - production files unlocked`,
      });
      await notifyAdmins({
        type: 'proof_approved',
        title: `${order.orderNumber} ready for production`,
        message: 'Every item has an approved proof. Print-ready files are being generated.',
        link: `/admin/orders/${order._id}`,
        email: false,
      });
      if (opts.enqueue !== false) await enqueueProductionFiles(order._id);
    }
  }
  return { ready, changed };
}

/**
 * Run `fn` in a MongoDB transaction (retries transient errors). Shared by the S3 services.
 * Requires a replica set (Atlas, and the in-memory dev/test DB are both replica sets).
 */
export function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(fn);
}
