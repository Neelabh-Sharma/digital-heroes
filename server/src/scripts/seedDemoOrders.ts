/**
 * Demo order history for the demo customer (customer@digitalheroes.demo), so dashboards and
 * reports are not empty on a fresh install. Runs after the catalogue seed (scripts/seedData.ts).
 *
 * Every order goes through the REAL services: server pricing, design snapshots, the webhook
 * fulfilment path (with a synthetic, clearly-labelled `evt_demo_*` Stripe event - no money moves),
 * invoices, proof rendering, customer approvals and pipeline transitions. Orders are then
 * back-dated so the revenue chart spans several weeks.
 *
 * Robust by design: missing products are skipped, and if rendering is unavailable the affected
 * scenario stops where it is (the order simply stays in ARTWORK) instead of failing the seed.
 * Idempotent: does nothing when the demo customer already has orders.
 */
import { randomUUID } from 'crypto';
import type Stripe from 'stripe';
import { Design, Invoice, Order, OrderItem, Payment, Product, ProductTemplate, ProofVersion, Setting, User, type OrderStatus } from '../models';
import type { AuthUser } from '../middleware/auth';
import { logger } from '../utils/logger';
import { createOrder } from '../services/order.service';
import { handleStripeEvent } from '../services/payment.service';
import { approveVersion, autoIssueProofsForOrder, requestChanges } from '../services/proof.service';
import { transition } from '../services/pipeline.service';
import { getSetting, setArchived } from '../services/admin.service';
import { drainJobs } from '../jobs';

export const DEMO_CUSTOMER_EMAIL = 'customer@digitalheroes.demo';

interface Scenario {
  slug: string;
  quantity?: number;
  /** final state */
  target: OrderStatus | 'CHANGES' | 'ARCHIVED';
  daysAgo: number;
  /** replaces {{placeholders}} with sample values for variable-data templates */
  sample?: Record<string, string>;
}

const SCENARIOS: Scenario[] = [
  { slug: 'self-inking-stamps', quantity: 3, target: 'ARCHIVED', daysAgo: 52 },
  { slug: 'running-race-bibs', quantity: 400, target: 'COMPLETED', daysAgo: 38, sample: { bib: '1042', name: 'PRIYA' } },
  { slug: 'acrylic-trophies', quantity: 12, target: 'COMPLETED', daysAgo: 24 },
  { slug: 'mtb-handlebar-number-boards', quantity: 80, target: 'PRODUCTION', daysAgo: 12, sample: { number: '27', rider: 'A. MENON' } },
  { slug: 'custom-vinyl-stickers', quantity: 250, target: 'PROOF', daysAgo: 6 },
  { slug: 'laser-cut-signs', quantity: 2, target: 'CHANGES', daysAgo: 4 },
  { slug: 'engraved-award-plaques', quantity: 6, target: 'ORDER', daysAgo: 1 },
  { slug: 'roll-product-labels', quantity: 1000, target: 'QUOTE', daysAgo: 0 },
];

const fill = (text: unknown, sample?: Record<string, string>) =>
  typeof text === 'string' && sample ? text.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (m, k: string) => sample[k] ?? m) : text;

async function designFor(customerId: unknown, s: Scenario) {
  const product = await Product.findOne({ slug: s.slug, isActive: true }).lean();
  if (!product) return null;
  const tpl = await ProductTemplate.findOne({ product: product._id, isActive: true }).sort({ sortOrder: 1 }).lean();
  if (!tpl) return null;
  const elements = (tpl.elements ?? []).map((e) => ({ ...e, text: fill(e.text, s.sample) }));
  const design = await Design.create({
    owner: customerId,
    product: product._id,
    template: tpl._id,
    name: `${tpl.name} (demo)`,
    widthMm: tpl.widthMm,
    heightMm: tpl.heightMm,
    bleedMm: product.print?.bleedMm ?? 2,
    safeMm: product.print?.safeMm ?? 3,
    background: tpl.background ?? '#ffffff',
    elements,
    placeholders: [],
  });
  return { product, design, widthMm: tpl.widthMm, heightMm: tpl.heightMm };
}

/** Synthetic Checkout Session event, processed by the real webhook handler (signature step skipped). */
async function simulatePayment(order: { _id: unknown; totals: { total: number }; currency: string }) {
  const sessionId = `cs_demo_${randomUUID().replace(/-/g, '')}`;
  const event = {
    id: `evt_demo_${randomUUID().replace(/-/g, '')}`,
    object: 'event',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: sessionId,
        object: 'checkout.session',
        amount_total: order.totals.total,
        currency: order.currency,
        client_reference_id: String(order._id),
        metadata: { orderId: String(order._id), demo: 'true' },
        payment_status: 'paid',
        payment_intent: `pi_demo_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      },
    },
  } as unknown as Stripe.Event;
  await handleStripeEvent(event);
}

/** Shift every timestamp of an order (and its invoice/payment/items) back by `days`. */
async function backdate(orderId: unknown, days: number) {
  if (!days) return;
  const shift = (d?: Date | null) => (d ? new Date(new Date(d).getTime() - days * 86400_000) : d);
  const o = await Order.findById(orderId).lean();
  if (!o) return;
  await Order.collection.updateOne(
    { _id: o._id },
    {
      $set: {
        createdAt: shift(o.createdAt),
        paidAt: shift(o.paidAt),
        completedAt: shift(o.completedAt),
        statusHistory: o.statusHistory.map((h) => ({ ...h, at: shift(h.at) })),
        ...(o.archivedAt ? { archivedAt: shift(o.archivedAt) } : {}),
      },
    },
  );
  const inv = await Invoice.findOne({ order: o._id }).lean();
  if (inv) await Invoice.collection.updateOne({ _id: inv._id }, { $set: { issuedAt: shift(inv.issuedAt), dueAt: shift(inv.dueAt), createdAt: shift(inv.createdAt) } });
  const pays = await Payment.find({ order: o._id }).lean();
  for (const p of pays) await Payment.collection.updateOne({ _id: p._id }, { $set: { paidAt: shift(p.paidAt), createdAt: shift(p.createdAt) } });
  await OrderItem.collection.updateMany({ order: o._id }, { $set: { createdAt: shift(o.createdAt) } });
}

async function approveAll(orderId: unknown, customer: AuthUser) {
  const versions = await ProofVersion.find({ order: orderId, status: 'pending' }).lean();
  for (const v of versions) await approveVersion(customer, String(v._id), v.checksum);
  return versions.length;
}

async function runScenario(s: Scenario, customer: AuthUser, admin: AuthUser) {
  const d = await designFor(customer.id, s);
  if (!d) {
    logger.info({ slug: s.slug }, 'Demo order skipped: product or template missing');
    return null;
  }
  const order = await createOrder(customer, {
    items: [{ productId: String(d.product._id), widthMm: d.widthMm, heightMm: d.heightMm, quantity: s.quantity ?? d.product.quantity?.default ?? 50, designId: String(d.design._id) }],
    notes: 'Demo order (seed)',
  });
  const id = String(order._id);
  try {
    if (s.target !== 'QUOTE') {
      // The payment enqueues the real auto-issue job; for the ORDER-stage demo it is paused briefly.
      const prevAuto = await getSetting<boolean>('autoIssueProofs');
      if (s.target === 'ORDER') await Setting.updateOne({ key: 'autoIssueProofs' }, { $set: { value: false } }, { upsert: true });
      try {
        await simulatePayment(order as never);
        await drainJobs();
      } finally {
        if (s.target === 'ORDER') await Setting.updateOne({ key: 'autoIssueProofs' }, { $set: { value: prevAuto !== false } }, { upsert: true });
      }
      if (s.target !== 'ORDER') {
        if ((await Order.findById(id).select('status').lean())?.status === 'ORDER') await autoIssueProofsForOrder(id);
        if (await OrderItem.exists({ order: id, proofState: 'none' })) throw new Error('proof rendering unavailable');
      }
      if (s.target === 'CHANGES') {
        const v = await ProofVersion.findOne({ order: id, status: 'pending' }).lean();
        if (v) await requestChanges(customer, String(v._id), 'Could you make the lettering a little larger and switch to brushed steel standoffs?');
      }
      if (['PRODUCTION', 'COMPLETED', 'ARCHIVED'].includes(s.target)) {
        await approveAll(id, customer);
        await drainJobs();
        await transition(id, 'PRODUCTION', admin, 'Scheduled on press');
        if (s.target !== 'PRODUCTION') {
          await transition(id, 'COMPLETED', admin, 'Dispatched via BlueDart');
          if (s.target === 'ARCHIVED') await setArchived(admin, id, true);
        }
      }
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message, slug: s.slug }, 'Demo order stopped early (kept in its current stage)');
  }
  await backdate(id, s.daysAgo);
  return id;
}

export async function seedDemoOrders(): Promise<void> {
  const customerDoc = await User.findOne({ email: DEMO_CUSTOMER_EMAIL }).lean();
  if (!customerDoc) {
    logger.info('Demo orders skipped: demo customer not found');
    return;
  }
  if (await Order.exists({ customer: customerDoc._id })) {
    logger.info('Demo orders already present - skipped');
    return;
  }
  const adminDoc = await User.findOne({ role: 'admin', isActive: true }).sort({ createdAt: 1 }).lean();
  if (!adminDoc) {
    logger.info('Demo orders skipped: no admin account');
    return;
  }
  const customer: AuthUser = { id: String(customerDoc._id), role: 'customer', email: customerDoc.email, name: customerDoc.name };
  const admin: AuthUser = { id: String(adminDoc._id), role: 'admin', email: adminDoc.email, name: adminDoc.name };

  let created = 0;
  for (const s of SCENARIOS) {
    try {
      if (await runScenario(s, customer, admin)) created++;
    } catch (err) {
      logger.warn({ err: (err as Error).message, slug: s.slug }, 'Demo order could not be created');
    }
  }
  await drainJobs(); // let background production-file generation finish before the CLI disconnects
  logger.info({ created }, 'Demo orders seeded');
}
