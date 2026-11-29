/** Fixtures for the render / designs / uploads / CSV / production tests (S2). */
import { randomUUID, createHash } from 'crypto';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { Order, OrderItem, Product, ProductCategory, Proof, ProofVersion } from '../src/models';
import type { DesignSnapshot } from '../src/services/render';

export async function createProduct(overrides: Record<string, unknown> = {}) {
  const cat = await ProductCategory.create({ slug: `race-numbers-${randomUUID().slice(0, 8)}`, name: 'Race & Event Numbers' });
  return Product.create({
    slug: `running-race-bibs-${randomUUID().slice(0, 8)}`,
    name: 'Running Race Bibs',
    category: cat._id,
    pricing: { baseUnitPrice: 2000 },
    dimensions: { minWidthMm: 50, maxWidthMm: 400, minHeightMm: 50, maxHeightMm: 400, defaultWidthMm: 150, defaultHeightMm: 100 },
    print: { bleedMm: 3, safeMm: 5, dpi: 150, shape: 'rect', allowedFonts: [], minFontSizePt: 6, maxFontSizePt: 200 },
    supportsVariableData: true,
    ...overrides,
  });
}

export const textEl = (o: Record<string, unknown> = {}) => ({
  id: 'name',
  type: 'text',
  x: 10,
  y: 60,
  width: 130,
  height: 25,
  rotation: 0,
  text: '{{name}}',
  fontFamily: 'Inter',
  fontWeight: 700,
  fontSize: 28,
  fill: '#111111',
  align: 'center',
  verticalAlign: 'middle',
  fit: 'shrink',
  minFontSize: 10,
  ...o,
});

export const bibEl = (o: Record<string, unknown> = {}) =>
  textEl({ id: 'bib', y: 10, height: 45, text: '{{bib}}', fontFamily: 'Oswald', fontSize: 90, minFontSize: 30, ...o });

export function designBody(productId: string, elements: unknown[] = [bibEl(), textEl()]) {
  return { productId, name: 'Marathon bib', widthMm: 150, heightMm: 100, background: '#ffffff', elements };
}

export async function pngBuffer(w = 800, h = 600) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 40, b: 40 } } })
    .png()
    .toBuffer();
}

export async function pdfBuffer(wPt = 425.2, hPt = 283.5, pages = 1) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([wPt, hPt]);
    p.drawRectangle({ x: 10, y: 10, width: wPt - 20, height: hPt - 20, borderWidth: 2 });
  }
  return Buffer.from(await doc.save());
}

export const SAFE_SVG = Buffer.from(
  '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="#0a7"/><circle cx="100" cy="50" r="40" fill="#fff"/></svg>',
);

export function baseSnapshot(o: Partial<DesignSnapshot> = {}): DesignSnapshot {
  return {
    productId: 'p',
    productName: 'Running Race Bibs',
    categorySlug: 'race-numbers',
    widthMm: 150,
    heightMm: 100,
    bleedMm: 3,
    safeMm: 5,
    dpi: 150,
    shape: 'rect',
    cornerRadiusMm: 0,
    background: '#ffffff',
    elements: [],
    placeholders: [],
    assetChecksums: {},
    ...o,
  };
}

/**
 * Minimal order -> item -> proof -> version chain created directly (the order/proof services are
 * owned by another module). `approved` controls the version status + item pointer.
 */
export async function createOrderWithProof(opts: { customerId: unknown; productId: unknown; snapshot: DesignSnapshot; approved: boolean; csvJob?: unknown; adminId: unknown }) {
  const orderNumber = `DH-${Math.floor(100000 + Math.random() * 899999)}`;
  const order = await Order.create({
    orderNumber,
    customer: opts.customerId,
    status: opts.approved ? 'PRODUCTION' : 'PROOF',
    totals: { subtotal: 1000, discount: 0, net: 1000, tax: 180, total: 1180, taxRate: 0.18 },
    itemCount: 1,
    productionReady: opts.approved,
  });
  const item = await OrderItem.create({
    order: order._id,
    customer: opts.customerId,
    lineNumber: 1,
    product: opts.productId,
    productSnapshot: { name: 'Running Race Bibs', slug: 'running-race-bibs', categorySlug: 'race-numbers', bleedMm: 3, safeMm: 5, dpi: 150 },
    configuration: { widthMm: opts.snapshot.widthMm, heightMm: opts.snapshot.heightMm, quantity: 10 },
    pricing: { total: 1000 },
    lineTotal: 1000,
    artworkSource: 'designer',
    designSnapshot: opts.snapshot,
    csvJob: opts.csvJob,
  });
  const proof = await Proof.create({ order: order._id, orderItem: item._id, customer: opts.customerId, status: opts.approved ? 'approved' : 'awaiting_customer', currentVersion: 1 });
  const pv = await ProofVersion.create({
    proof: proof._id,
    order: order._id,
    orderItem: item._id,
    version: 1,
    source: opts.csvJob ? 'csv' : 'designer',
    designSnapshot: opts.snapshot,
    csvJob: opts.csvJob,
    checksum: createHash('sha256').update(JSON.stringify(opts.snapshot)).digest('hex'),
    createdBy: opts.adminId,
    status: opts.approved ? 'approved' : 'pending',
    decidedAt: opts.approved ? new Date() : undefined,
  });
  proof.latestVersion = pv._id;
  if (opts.approved) proof.approvedVersion = pv._id;
  await proof.save();
  item.proof = proof._id;
  item.proofState = opts.approved ? 'approved' : 'pending';
  if (opts.approved) item.approvedProofVersion = pv._id;
  await item.save();
  return { order, item, proof, pv, orderNumber };
}
