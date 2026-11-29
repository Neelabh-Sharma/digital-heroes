/**
 * Shared fixtures for the orders / payments / proofs test files (S3).
 * Uses the REAL catalogue seed, pricing engine, design snapshots and renderer.
 */
import request from 'supertest';
import Stripe from 'stripe';
import { randomUUID } from 'crypto';
import { app, createUser } from './helpers';
import { Design, Material, Order, PricingRule, Product, ProductCategory, Setting } from '../src/models';
import { drainJobs } from '../src/jobs';

export { app, createUser };

let seeded = false;

/**
 * Minimal, deterministic catalogue (independent of the full demo seed so these tests are stable):
 * two divisions, substrates/finishes, two products and the default pricing rules
 * (volume tiers 0/5/10/15/20 %, GST 18 %).
 */
export async function seedCatalogue() {
  if (seeded) return;
  const cat = async (slug: string, name: string) =>
    ProductCategory.findOneAndUpdate({ slug }, { $set: { slug, name, isActive: true } }, { upsert: true, new: true });
  const mat = async (slug: string, name: string, kind: 'substrate' | 'finish', extra: Record<string, number> = {}) =>
    Material.findOneAndUpdate({ slug }, { $set: { slug, name, kind, isActive: true, ...extra } }, { upsert: true, new: true });
  const labels = await cat('labels-stickers', 'Labels & Stickers');
  const trophies = await cat('trophies', 'Trophies');
  const vinyl = await mat('vinyl-white-gloss', 'White Gloss Vinyl', 'substrate', { pricePerSqCm: 2 });
  const matte = await mat('vinyl-white-matte', 'White Matte Vinyl', 'substrate', { pricePerSqCm: 3 });
  const none = await mat('finish-none', 'No laminate', 'finish');
  const lam = await mat('laminate-gloss', 'Gloss Laminate', 'finish', { pricePerUnit: 150 });
  const acrylic = await mat('acrylic-clear-5mm', 'Clear Acrylic 5 mm', 'substrate', { priceMultiplier: 1.4 });
  const races = await cat('race-numbers', 'Race & Event Numbers');
  const prod = async (slug: string, name: string, category: unknown, materials: unknown[], finishes: unknown[], pricing: Record<string, number>, qty: Record<string, number>, vdp = false) =>
    Product.findOneAndUpdate(
      { slug },
      {
        $set: {
          slug,
          name,
          category,
          pricing,
          dimensions: { minWidthMm: 20, maxWidthMm: 300, minHeightMm: 20, maxHeightMm: 300, stepMm: 1, defaultWidthMm: 50, defaultHeightMm: 50 },
          quantity: qty,
          materials,
          finishes,
          print: { bleedMm: 2, safeMm: 3, dpi: 300, shape: 'rect', cornerRadiusMm: 0, allowedFonts: [], minFontSizePt: 6, maxFontSizePt: 200 },
          supportsDesigner: true,
          supportsUpload: true,
          supportsVariableData: vdp,
          isActive: true,
        },
      },
      { upsert: true, new: true },
    );
  await prod('custom-vinyl-stickers', 'Custom Vinyl Stickers', labels._id, [vinyl._id, matte._id], [none._id, lam._id], { baseUnitPrice: 400, ratePerSqCm: 30, setupFee: 19900, minUnitPrice: 600 }, { min: 25, max: 10000, step: 1, default: 100 });
  await prod('acrylic-trophies', 'Acrylic Trophies', trophies._id, [acrylic._id], [none._id], { baseUnitPrice: 45000, ratePerSqCm: 20, setupFee: 0, minUnitPrice: 0 }, { min: 1, max: 500, step: 1, default: 5 });
  await prod('running-race-bibs', 'Running Race Bibs', races._id, [vinyl._id], [none._id], { baseUnitPrice: 1200, ratePerSqCm: 2, setupFee: 49900, minUnitPrice: 0 }, { min: 1, max: 20000, step: 1, default: 100 }, true);
  await PricingRule.findOneAndUpdate(
    { name: 'Standard volume discount' },
    {
      $set: {
        type: 'volume_discount',
        scope: 'global',
        isActive: true,
        priority: 0,
        tiers: [
          { minQty: 1, maxQty: 49, percent: 0 },
          { minQty: 50, maxQty: 99, percent: 5 },
          { minQty: 100, maxQty: 249, percent: 10 },
          { minQty: 250, maxQty: 499, percent: 15 },
          { minQty: 500, percent: 20 },
        ],
      },
    },
    { upsert: true },
  );
  await PricingRule.findOneAndUpdate({ name: 'GST 18%' }, { $set: { type: 'tax', scope: 'global', taxRate: 0.18, taxLabel: 'GST', isActive: true } }, { upsert: true });
  await Setting.updateOne({ key: 'autoIssueProofs' }, { $set: { value: true } }, { upsert: true });
  seeded = true;
}

export async function product(slug = 'custom-vinyl-stickers') {
  const p = await Product.findOne({ slug }).lean();
  if (!p) throw new Error(`product ${slug} missing - did the catalogue seed run?`);
  return p;
}

/** A valid 50 x 50 mm design (one text element inside the safe box) owned by `ownerId`. */
export async function makeDesign(ownerId: unknown, slug = 'custom-vinyl-stickers', text = 'HELLO HEROES', size = { w: 50, h: 50 }) {
  const p = await product(slug);
  return Design.create({
    owner: ownerId,
    product: p._id,
    name: `Test ${text}`,
    widthMm: size.w,
    heightMm: size.h,
    bleedMm: p.print?.bleedMm ?? 2,
    safeMm: p.print?.safeMm ?? 3,
    background: '#ffffff',
    placeholders: [...text.matchAll(/\{\{\s*([\w-]+)\s*\}\}/g)].map((m) => m[1]),
    elements: [
      {
        id: 'title',
        type: 'text',
        x: 8,
        y: 18,
        width: size.w - 16,
        height: 12,
        rotation: 0,
        text,
        fontFamily: 'Inter',
        fontWeight: 700,
        fontSize: 12,
        fill: '#111111',
        align: 'center',
        verticalAlign: 'middle',
        fit: 'shrink',
        minFontSize: 6,
        maxFontSize: 14,
      },
    ],
  });
}

export async function orderBody(ownerId: unknown, opts: { quantity?: number; slug?: string; text?: string; extra?: Record<string, unknown> } = {}) {
  const slug = opts.slug ?? 'custom-vinyl-stickers';
  const p = await product(slug);
  const design = await makeDesign(ownerId, slug, opts.text);
  return {
    items: [
      {
        productId: String(p._id),
        widthMm: 50,
        heightMm: 50,
        quantity: opts.quantity ?? 100,
        materialId: String(p.materials[0]),
        finishId: String(p.finishes[0]),
        designId: String(design._id),
        ...(opts.extra ?? {}),
      },
    ],
    customerDetails: { name: 'Test Customer', email: 'buyer@example.com', address: { line1: '1 Test Road', city: 'Bengaluru', country: 'IN' } },
  };
}

export async function createOrder(auth: Record<string, string>, ownerId: unknown, opts: Parameters<typeof orderBody>[1] = {}) {
  const res = await request(app).post('/api/v1/orders').set(auth).send(await orderBody(ownerId, opts));
  if (res.status !== 201) throw new Error(`order create failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

/** Build a Checkout Session event the way Stripe sends it. */
export function sessionEvent(
  order: { _id: string; totals: { total: number }; currency: string },
  overrides: Partial<{ type: string; amount: number; currency: string; sessionId: string; eventId: string; paymentStatus: string }> = {},
) {
  return {
    id: overrides.eventId ?? `evt_${randomUUID().replace(/-/g, '')}`,
    object: 'event',
    type: overrides.type ?? 'checkout.session.completed',
    api_version: '2025-02-24.acacia',
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: overrides.sessionId ?? `cs_test_${randomUUID().replace(/-/g, '')}`,
        object: 'checkout.session',
        amount_total: overrides.amount ?? order.totals.total,
        currency: overrides.currency ?? order.currency,
        client_reference_id: order._id,
        metadata: { orderId: order._id },
        mode: 'payment',
        payment_status: overrides.paymentStatus ?? 'paid',
        status: 'complete',
        payment_intent: `pi_${randomUUID().replace(/-/g, '').slice(0, 20)}`,
      },
    },
  };
}

/** POST a correctly signed webhook delivery. */
export function postWebhook(event: unknown, secret = process.env.STRIPE_WEBHOOK_SECRET!) {
  const payload = JSON.stringify(event);
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
  return request(app).post('/api/v1/payments/webhook').set('Content-Type', 'application/json').set('Stripe-Signature', signature).send(payload);
}

/** Simulate Stripe confirming payment, then let background jobs (proof auto-issue) finish. */
export async function payOrder(order: { _id: string; totals: { total: number }; currency: string }) {
  const res = await postWebhook(sessionEvent(order));
  if (res.status !== 200) throw new Error(`webhook failed ${res.status} ${JSON.stringify(res.body)}`);
  await drainJobs();
  return Order.findById(order._id).lean();
}

export { drainJobs };
