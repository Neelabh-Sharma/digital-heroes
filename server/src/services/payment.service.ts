/**
 * Stripe payments.
 *
 *  Checkout: server-computed, tax-inclusive line amounts that sum EXACTLY to order.totals!.total;
 *  metadata.orderId + client_reference_id link the session to the order.
 *
 *  Webhook (the ONLY way an order becomes paid - the success redirect is never trusted):
 *   1. signature verified with STRIPE_WEBHOOK_SECRET on the raw body (400 on failure)
 *   2. idempotency: every event id is claimed once in WebhookEvent (unique index); duplicate
 *      deliveries are acknowledged with 200 and not re-processed
 *   3. amount_total & currency must equal the order; the order must not already be paid
 *   4. one transaction: Payment paid + Order paid + QUOTE -> ORDER + Invoice record
 *   5. after commit: invoice PDF, notifications, background proof auto-issue (ARTWORK -> PROOF)
 */
import Stripe from 'stripe';
import { Types } from 'mongoose';
import { Order, OrderItem, Payment, WebhookEvent } from '../models';
import type { AuthUser } from '../middleware/auth';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';
import { assertOwnerOrAdmin, toObjectId } from '../utils/ownership';
import { logger } from '../utils/logger';
import { audit } from './audit.service';
import { notify, notifyAdmins } from './notification.service';
import { SYSTEM_ACTOR, transition, withTransaction } from './pipeline.service';
import { createInvoiceForOrder, generateInvoicePdf } from './invoice.service';
import { AFTER_PAYMENT_JOB } from './proof.service';
import { enqueue } from '../jobs';

let client: Stripe | null = null;

/** Stripe API client; 503 PAYMENTS_NOT_CONFIGURED when no secret key is set. */
export function getStripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) {
    throw new ApiError(503, 'PAYMENTS_NOT_CONFIGURED', 'Online payments are not configured (STRIPE_SECRET_KEY missing)');
  }
  if (!client) client = new Stripe(env.STRIPE_SECRET_KEY, { maxNetworkRetries: 1, timeout: 20000, appInfo: { name: 'digital-heroes' } });
  return client;
}

/** Tax-inclusive amount per line; the last line absorbs any rounding so the sum equals the order total. */
export function checkoutLineAmounts(items: { pricing: unknown }[], orderTotal: number): number[] {
  const amounts = items.map((it) => Number((it.pricing as { total: number }).total));
  const diff = orderTotal - amounts.reduce((a, b) => a + b, 0);
  if (amounts.length) amounts[amounts.length - 1] += diff;
  if (amounts.some((a) => !Number.isInteger(a) || a <= 0)) throw new ApiError(500, 'PRICING_INCONSISTENT', 'Order line amounts are invalid');
  return amounts;
}

const clientBase = () => env.CLIENT_URL.replace(/\/$/, '');

export async function createCheckoutSession(user: AuthUser, orderId: string) {
  const order = await Order.findById(toObjectId(orderId, 'Order'));
  if (!order) throw ApiError.notFound('Order');
  assertOwnerOrAdmin(user, order.customer, 'Order');
  if (order.paymentStatus === 'paid') throw new ApiError(409, 'ALREADY_PAID', 'This order has already been paid');
  if (order.status !== 'QUOTE') throw new ApiError(409, 'ORDER_NOT_PAYABLE', `Orders in ${order.status} cannot be paid`);
  const stripe = getStripe();

  const items = await OrderItem.find({ order: order._id }).sort({ lineNumber: 1 }).lean();
  if (!items.length) throw new ApiError(409, 'ORDER_NOT_PAYABLE', 'Order has no items');
  const amounts = checkoutLineAmounts(items, order.totals!.total);
  const currency = (env.CURRENCY || order.currency).toLowerCase();
  if (currency !== order.currency.toLowerCase()) {
    throw new ApiError(500, 'CURRENCY_MISMATCH', `Order currency ${order.currency} differs from configured ${currency}`);
  }

  // Close a previous unpaid session so only one can ever be paid (best-effort).
  const previous = await Payment.find({ order: order._id, status: 'created' }).lean();
  for (const p of previous) await expireCheckoutSession(p.stripeCheckoutSessionId);

  const id = String(order._id);
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    currency,
    line_items: items.map((it, i) => {
      const c = it.configuration!;
      const details = [`${c.quantity} pcs`, `${c.widthMm} x ${c.heightMm} mm`, c.materialName, c.finishName].filter(Boolean).join(' - ');
      return {
        quantity: 1,
        price_data: {
          currency,
          unit_amount: amounts[i],
          product_data: {
            name: `${it.productSnapshot?.name ?? 'Custom print'} (line ${it.lineNumber})`.slice(0, 250),
            description: `${details} - incl. ${order.totals!.taxLabel ?? 'tax'}`.slice(0, 500),
          },
        },
      };
    }),
    metadata: { orderId: id, orderNumber: order.orderNumber },
    payment_intent_data: { metadata: { orderId: id, orderNumber: order.orderNumber } },
    client_reference_id: id,
    customer_email: order.customerDetails?.email || user.email,
    success_url: `${clientBase()}/checkout/result?order=${id}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientBase()}/checkout/result?order=${id}&cancelled=1`,
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
  });
  if (!session.url) throw new ApiError(502, 'STRIPE_ERROR', 'Stripe did not return a checkout URL');

  await Payment.create({
    order: order._id,
    customer: order.customer,
    stripeCheckoutSessionId: session.id,
    amount: order.totals!.total,
    currency,
    status: 'created',
  });
  order.stripeCheckoutSessionId = session.id;
  order.paymentStatus = 'pending';
  await order.save();
  await audit({
    actor: user,
    action: 'payment.checkout_created',
    entityType: 'Order',
    entityId: order._id,
    summary: `${order.orderNumber}: checkout ${session.id} for ${order.totals!.total}`,
  });
  return { url: session.url, sessionId: session.id };
}

/** Best-effort expiry of an open Checkout Session (never throws). */
export async function expireCheckoutSession(sessionId: string) {
  try {
    if (!env.STRIPE_SECRET_KEY) return;
    await getStripe().checkout.sessions.expire(sessionId);
  } catch (err) {
    logger.warn({ err: (err as Error).message, sessionId }, 'Could not expire checkout session');
  }
  await Payment.updateOne({ stripeCheckoutSessionId: sessionId, status: 'created' }, { $set: { status: 'expired' } });
}

export async function paymentStatus(user: AuthUser, orderId: string) {
  const order = await Order.findById(toObjectId(orderId, 'Order')).select('customer paymentStatus status paidAt orderNumber').lean();
  if (!order) throw ApiError.notFound('Order');
  assertOwnerOrAdmin(user, order.customer, 'Order');
  return { orderId: String(order._id), orderNumber: order.orderNumber, paymentStatus: order.paymentStatus, status: order.status, paidAt: order.paidAt };
}

/* ------------------------------------------------------------------ */
/* Webhook                                                             */
/* ------------------------------------------------------------------ */

/** Verify the signature (throws 400) - the body MUST be the raw Buffer. */
export function constructWebhookEvent(rawBody: Buffer | string, signature: string | string[] | undefined): Stripe.Event {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    throw new ApiError(503, 'PAYMENTS_NOT_CONFIGURED', 'Stripe webhook secret is not configured');
  }
  if (!signature || Array.isArray(signature)) throw new ApiError(400, 'WEBHOOK_SIGNATURE_INVALID', 'Missing Stripe-Signature header');
  if (!Buffer.isBuffer(rawBody) && typeof rawBody !== 'string') {
    throw new ApiError(400, 'WEBHOOK_SIGNATURE_INVALID', 'Webhook body must be the raw request payload');
  }
  try {
    return Stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    throw new ApiError(400, 'WEBHOOK_SIGNATURE_INVALID', `Webhook signature verification failed: ${(err as Error).message}`);
  }
}

const STALE_MS = 5 * 60_000;

/** Claim an event id exactly once. Returns false for duplicates already processed / in flight. */
async function claimEvent(event: Stripe.Event): Promise<boolean> {
  try {
    await WebhookEvent.create({ eventId: event.id, type: event.type, status: 'processing' });
    return true;
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
    // A failed (or crashed long ago) attempt may be retried by Stripe - re-claim it atomically.
    const reclaimed = await WebhookEvent.findOneAndUpdate(
      { eventId: event.id, $or: [{ status: 'failed' }, { status: 'processing', updatedAt: { $lt: new Date(Date.now() - STALE_MS) } }] },
      { $set: { status: 'processing' }, $unset: { error: 1 } },
      { new: true },
    );
    return !!reclaimed;
  }
}

export interface WebhookOutcome {
  duplicate?: boolean;
  outcome: string;
  rejected?: string;
}

export async function handleStripeEvent(event: Stripe.Event): Promise<WebhookOutcome> {
  if (!(await claimEvent(event))) return { duplicate: true, outcome: 'duplicate' };
  try {
    const result = await dispatch(event);
    await WebhookEvent.updateOne(
      { eventId: event.id },
      { $set: { status: 'processed', processedAt: new Date(), ...(result.rejected ? { error: result.rejected } : {}) } },
    );
    return result;
  } catch (err) {
    await WebhookEvent.updateOne({ eventId: event.id }, { $set: { status: 'failed', error: String((err as Error).message).slice(0, 1000) } });
    throw err;
  }
}

async function dispatch(event: Stripe.Event): Promise<WebhookOutcome> {
  switch (event.type) {
    case 'checkout.session.completed': {
      const s = event.data.object as Stripe.Checkout.Session;
      if (s.payment_status === 'paid' || s.payment_status === 'no_payment_required') return fulfil(s, event.id);
      await Payment.updateOne({ stripeCheckoutSessionId: s.id }, { $addToSet: { eventIds: event.id } });
      return { outcome: 'awaiting_async_payment' };
    }
    case 'checkout.session.async_payment_succeeded':
      return fulfil(event.data.object as Stripe.Checkout.Session, event.id);
    case 'checkout.session.async_payment_failed':
      return markUnpaid(event.data.object as Stripe.Checkout.Session, event.id, 'failed', 'Asynchronous payment failed');
    case 'checkout.session.expired':
      return markUnpaid(event.data.object as Stripe.Checkout.Session, event.id, 'expired', 'Checkout session expired');
    case 'payment_intent.payment_failed': {
      const pi = event.data.object as Stripe.PaymentIntent;
      const reason = pi.last_payment_error?.message ?? 'Payment failed';
      const orderId = pi.metadata?.orderId;
      if (orderId && Types.ObjectId.isValid(orderId)) {
        await Order.updateOne({ _id: orderId, paymentStatus: { $in: ['unpaid', 'pending'] } }, { $set: { paymentStatus: 'failed' } });
        await audit({ actor: null, action: 'payment.failed', entityType: 'Order', entityId: orderId, summary: reason });
      }
      return { outcome: 'payment_failed_recorded' };
    }
    default:
      return { outcome: 'ignored' };
  }
}

function orderIdOf(s: Stripe.Checkout.Session): string | null {
  const id = s.metadata?.orderId ?? s.client_reference_id ?? null;
  return id && Types.ObjectId.isValid(id) ? id : null;
}

async function markUnpaid(s: Stripe.Checkout.Session, eventId: string, status: 'failed' | 'expired', reason: string): Promise<WebhookOutcome> {
  await Payment.updateOne(
    { stripeCheckoutSessionId: s.id, status: { $in: ['created'] } },
    { $set: { status, failureReason: reason }, $addToSet: { eventIds: eventId } },
  );
  const orderId = orderIdOf(s);
  if (orderId) {
    // Only the session currently attached to the order changes its payment status; never touch paid orders.
    const r = await Order.updateOne(
      { _id: orderId, stripeCheckoutSessionId: s.id, paymentStatus: { $in: ['pending', 'unpaid'] } },
      { $set: { paymentStatus: status === 'failed' ? 'failed' : 'unpaid' } },
    );
    if (r.modifiedCount && status === 'failed') {
      const order = await Order.findById(orderId).select('customer orderNumber').lean();
      if (order) {
        await notify({
          userId: order.customer,
          type: 'system',
          title: `Payment for ${order.orderNumber} did not go through`,
          message: 'Your payment could not be completed. You can try again from your order page.',
          link: `/dashboard/orders/${orderId}`,
        });
      }
    }
    await audit({ actor: null, action: `payment.${status}`, entityType: 'Order', entityId: orderId, summary: `${s.id}: ${reason}` });
  }
  return { outcome: `session_${status}` };
}

async function fulfil(s: Stripe.Checkout.Session, eventId: string): Promise<WebhookOutcome> {
  const orderId = orderIdOf(s);
  if (!orderId) return { outcome: 'ignored', rejected: 'NO_ORDER_REFERENCE' };
  const order = await Order.findById(orderId);
  if (!order) return { outcome: 'ignored', rejected: 'ORDER_NOT_FOUND' };
  let payment = await Payment.findOne({ stripeCheckoutSessionId: s.id });
  const paymentIntentId = typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent?.id ?? undefined);

  const amountOk = s.amount_total === order.totals!.total && (!payment || payment.amount === s.amount_total);
  const currencyOk = (s.currency ?? '').toLowerCase() === order.currency.toLowerCase();
  if (!amountOk || !currencyOk) {
    const detail = `expected ${order.totals!.total} ${order.currency}, got ${s.amount_total} ${s.currency}`;
    if (payment) {
      payment.status = 'failed';
      payment.failureReason = `AMOUNT_MISMATCH: ${detail}`;
      payment.eventIds.push(eventId);
      await payment.save();
    }
    await audit({ actor: null, action: 'payment.amount_mismatch', entityType: 'Order', entityId: order._id, summary: `${order.orderNumber}: ${detail}`, meta: { session: s.id } });
    await notifyAdmins({
      type: 'system',
      title: `Payment mismatch on ${order.orderNumber}`,
      message: `Stripe session ${s.id} reported ${detail}. The order was NOT marked as paid - review and refund in Stripe.`,
      link: `/admin/orders/${order._id}`,
    });
    return { outcome: 'rejected', rejected: 'AMOUNT_MISMATCH' };
  }

  if (!payment) {
    payment = await Payment.create({
      order: order._id,
      customer: order.customer,
      stripeCheckoutSessionId: s.id,
      amount: s.amount_total ?? 0,
      currency: (s.currency ?? order.currency).toLowerCase(),
      status: 'created',
    });
  }

  // Already paid: either a replay of the same session, or a second distinct session was paid.
  if (order.paymentStatus === 'paid' || order.status !== 'QUOTE') {
    if (payment.status === 'paid') return { outcome: 'already_paid' };
    payment.status = 'paid';
    payment.paidAt = new Date();
    payment.stripePaymentIntentId = paymentIntentId;
    payment.eventIds.push(eventId);
    await payment.save();
    const why = order.paymentStatus === 'paid' ? 'a second payment for an already-paid order' : `payment for an order in ${order.status}`;
    await audit({ actor: null, action: 'payment.needs_refund', entityType: 'Order', entityId: order._id, summary: `${order.orderNumber}: ${why} (${s.id})` });
    await notifyAdmins({
      type: 'system',
      title: `Refund needed: ${order.orderNumber}`,
      message: `Stripe session ${s.id} captured ${why}. Refund it from the Stripe dashboard.`,
      link: `/admin/orders/${order._id}`,
    });
    return { outcome: 'refund_required' };
  }

  const now = new Date();
  let effects: (() => Promise<void>)[] = [];
  let invoiceId: unknown;
  await withTransaction(async (session) => {
    effects = [];
    await Payment.updateOne(
      { _id: payment!._id },
      { $set: { status: 'paid', paidAt: now, stripePaymentIntentId: paymentIntentId }, $addToSet: { eventIds: eventId } },
      { session },
    );
    const paid = await Order.findOneAndUpdate(
      { _id: order._id, status: 'QUOTE', paymentStatus: { $ne: 'paid' } },
      { $set: { paymentStatus: 'paid', paidAt: now, stripeCheckoutSessionId: s.id } },
      { new: true, session },
    );
    if (!paid) throw ApiError.conflict('Order changed while recording the payment');
    await transition(paid._id, 'ORDER', SYSTEM_ACTOR, `Payment confirmed by Stripe (${paymentIntentId ?? s.id})`, { session, afterCommit: effects });
    const inv = await createInvoiceForOrder(paid, session);
    invoiceId = inv._id;
  });
  for (const fx of effects) await fx();

  await audit({
    actor: null,
    action: 'payment.succeeded',
    entityType: 'Order',
    entityId: order._id,
    summary: `${order.orderNumber}: ${s.amount_total} ${s.currency} via ${s.id}`,
    meta: { paymentIntentId, eventId },
  });
  try {
    await generateInvoicePdf(invoiceId);
  } catch (err) {
    // The download endpoint regenerates lazily, so a PDF hiccup never blocks fulfilment.
    logger.error({ err, invoiceId }, 'Invoice PDF generation failed');
  }
  await notifyAdmins({
    type: 'payment_received',
    title: `New paid order ${order.orderNumber}`,
    message: `${order.customerDetails?.name ?? 'A customer'} paid ${(order.totals!.total / 100).toFixed(2)} ${order.currency.toUpperCase()}.`,
    link: `/admin/orders/${order._id}`,
    email: false,
  });
  enqueue(AFTER_PAYMENT_JOB, { orderId: String(order._id) });
  return { outcome: 'paid' };
}
