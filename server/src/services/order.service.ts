/**
 * Orders: creation (server-side pricing + artwork snapshots), listing with strict customer
 * isolation, detail, cancellation, one-click reorder and customer artwork revisions.
 *
 * Client-supplied prices/totals are never read: every line is re-priced with pricing.quote()
 * and the order totals are the sum of those server quotes.
 */
import { Types } from 'mongoose';
import {
  ArtworkFile,
  Design,
  Order,
  OrderItem,
  Product,
  ProofVersion,
  User,
  nextNumber,
  type OrderStatus,
} from '../models';
import type { AuthUser } from '../middleware/auth';
import { ApiError } from '../utils/ApiError';
import { assertOwnerOrAdmin, toObjectId } from '../utils/ownership';
import { pageMeta } from '../utils/response';
import { quote, type PriceQuote } from './pricing.service';
import { snapshotFromDesign, snapshotFromUploads } from './design.service';
import { attachCsvJobToOrderItem, cloneCsvJob } from './csv.service';
import type { DesignSnapshot } from './render/types';
import { audit } from './audit.service';
import { notify } from './notification.service';
import { getSetting } from './admin.service';
import { allowedTransitions, transition, withTransaction } from './pipeline.service';
import { issueVersion, latestPreviewUrls } from './proof.service';
import { invoiceRefForOrder } from './invoice.service';
import { signedUrl } from './storage.service';
import { logger } from '../utils/logger';

export interface OrderItemInput {
  productId: string;
  widthMm: number;
  heightMm: number;
  quantity: number;
  materialId?: string;
  finishId?: string;
  options?: Record<string, string | number | boolean>;
  designId?: string;
  artworkFileIds?: string[];
  csvJobId?: string;
}

export interface CustomerDetailsInput {
  name: string;
  email: string;
  phone?: string;
  company?: string;
  address?: Record<string, string | undefined>;
}

export interface CreateOrderInput {
  items: OrderItemInput[];
  customerDetails?: CustomerDetailsInput;
  notes?: string;
}

/** Re-throw a sub-service error with the item position, keeping status/code. */
function atItem(i: number, err: unknown): never {
  if (err instanceof ApiError) throw new ApiError(err.statusCode, err.code, `Item ${i + 1}: ${err.message}`, err.details);
  throw err;
}

type ProductWithCategory = {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  isActive?: boolean | null;
  supportsDesigner?: boolean | null;
  supportsUpload?: boolean | null;
  supportsVariableData?: boolean | null;
  category?: { slug?: string; name?: string } | null;
  print?: { bleedMm?: number; safeMm?: number; dpi?: number; shape?: string; cornerRadiusMm?: number } | null;
};

async function loadProduct(productId: string): Promise<ProductWithCategory> {
  const product = (await Product.findById(toObjectId(productId, 'Product')).populate('category', 'slug name').lean()) as unknown as ProductWithCategory | null;
  if (!product || product.isActive === false) throw new ApiError(422, 'PRODUCT_UNAVAILABLE', 'Product is not available');
  return product;
}

const productSnapshotOf = (p: ProductWithCategory) => ({
  name: p.name,
  slug: p.slug,
  categorySlug: p.category?.slug,
  categoryName: p.category?.name,
  bleedMm: p.print?.bleedMm,
  safeMm: p.print?.safeMm,
  dpi: p.print?.dpi,
  shape: p.print?.shape,
  cornerRadiusMm: p.print?.cornerRadiusMm,
});

const configurationOf = (it: { widthMm: number; heightMm: number; quantity: number; materialId?: string; finishId?: string; options?: Record<string, unknown> }, q: PriceQuote) => ({
  widthMm: it.widthMm,
  heightMm: it.heightMm,
  quantity: it.quantity,
  material: it.materialId,
  materialName: q.material?.name,
  finish: it.finishId,
  finishName: q.finish?.name,
  options: it.options ?? {},
  optionLabels: Object.fromEntries((q.options ?? []).map((o) => [o.label || o.key, o.valueLabel])),
});

/** Artwork ids referenced by image elements of a snapshot. */
const snapshotArtworkIds = (s: DesignSnapshot | null | undefined) =>
  [...new Set((s?.elements ?? []).map((e) => e.artworkFile).filter((v): v is string => !!v))].filter((id) => Types.ObjectId.isValid(String(id)));

function aggregateTotals(quotes: PriceQuote[]) {
  const sum = (f: (q: PriceQuote) => number) => quotes.reduce((a, q) => a + f(q), 0);
  const net = sum((q) => q.net);
  const tax = sum((q) => q.tax.amount);
  return {
    subtotal: sum((q) => q.subtotal),
    discount: sum((q) => q.discount.amount),
    net,
    tax,
    total: net + tax,
    taxRate: quotes[0]?.tax.rate ?? 0.18,
    taxLabel: quotes[0]?.tax.label ?? 'GST',
  };
}

async function customerDetailsFor(user: AuthUser, input?: CustomerDetailsInput) {
  if (input) return { ...input, address: input.address ?? {} };
  const u = await User.findById(user.id).lean();
  return { name: u?.name ?? user.name, email: u?.email ?? user.email, phone: u?.phone, company: u?.company, address: u?.address ?? {} };
}

/** Delete a half-created order (used when a post-insert step such as CSV attachment fails). */
async function discardOrder(orderId: Types.ObjectId) {
  await OrderItem.deleteMany({ order: orderId });
  await Order.deleteOne({ _id: orderId });
}

/* ------------------------------------------------------------------ */
/* Create                                                              */
/* ------------------------------------------------------------------ */

export async function createOrder(user: AuthUser, input: CreateOrderInput) {
  const prepared: { it: OrderItemInput; q: PriceQuote; product: ProductWithCategory; snapshot: DesignSnapshot }[] = [];
  for (const [i, it] of input.items.entries()) {
    try {
      const product = await loadProduct(it.productId);
      if (it.designId && product.supportsDesigner === false) throw ApiError.validation('This product does not support the online designer');
      if (it.artworkFileIds?.length && product.supportsUpload === false) throw ApiError.validation('This product does not accept uploaded artwork');
      if (it.csvJobId && !product.supportsVariableData) throw ApiError.validation('This product does not support variable data (CSV)');
      const q = await quote({
        productId: it.productId,
        widthMm: it.widthMm,
        heightMm: it.heightMm,
        quantity: it.quantity,
        materialId: it.materialId,
        finishId: it.finishId,
        options: it.options,
      });
      const cfg = { productId: it.productId, widthMm: it.widthMm, heightMm: it.heightMm };
      const snapshot = it.designId ? await snapshotFromDesign(it.designId, user, cfg) : await snapshotFromUploads(it.artworkFileIds!, user, cfg);
      prepared.push({ it, q, product, snapshot });
    } catch (err) {
      atItem(i, err);
    }
  }

  const prefix = (await getSetting<string>('orderPrefix')) || 'DH';
  const orderNumber = await nextNumber(prefix, 'order');
  const customerDetails = await customerDetailsFor(user, input.customerDetails);
  const totals = aggregateTotals(prepared.map((p) => p.q));
  const orderId = new Types.ObjectId();
  const itemIds = prepared.map(() => new Types.ObjectId());

  await withTransaction(async (session) => {
    await Order.create(
      [
        {
          _id: orderId,
          orderNumber,
          customer: user.id,
          status: 'QUOTE',
          statusHistory: [{ from: null, to: 'QUOTE', by: user.id, byRole: user.role, note: 'Order created', at: new Date() }],
          paymentStatus: 'unpaid',
          currency: prepared[0]?.q.currency ?? 'inr',
          totals,
          itemCount: prepared.length,
          categorySlugs: [...new Set(prepared.map((p) => p.product.category?.slug).filter(Boolean))],
          customerDetails,
          notes: input.notes,
        },
      ],
      { session },
    );
    await OrderItem.insertMany(
      prepared.map((p, i) => ({
        _id: itemIds[i],
        order: orderId,
        customer: user.id,
        lineNumber: i + 1,
        product: p.product._id,
        productSnapshot: productSnapshotOf(p.product),
        configuration: configurationOf(p.it, p.q),
        pricing: p.q,
        lineTotal: p.q.net,
        artworkSource: p.it.designId ? 'designer' : 'upload',
        design: p.it.designId,
        designSnapshot: p.snapshot,
        artworkFiles: p.it.artworkFileIds?.length ? p.it.artworkFileIds : snapshotArtworkIds(p.snapshot),
      })),
      { session },
    );
  });

  // CSV jobs are linked by the CSV module (validates ownership + validation state).
  try {
    for (const [i, p] of prepared.entries()) {
      if (!p.it.csvJobId) continue;
      try {
        await attachCsvJobToOrderItem(p.it.csvJobId, String(orderId), String(itemIds[i]), user);
        await OrderItem.updateOne({ _id: itemIds[i] }, { $set: { csvJob: p.it.csvJobId } });
      } catch (err) {
        atItem(i, err);
      }
    }
  } catch (err) {
    await discardOrder(orderId);
    throw err;
  }

  await audit({
    actor: user,
    action: 'order.created',
    entityType: 'Order',
    entityId: orderId,
    summary: `${orderNumber} created (${prepared.length} item(s), total ${totals.total})`,
  });
  await notify({
    userId: user.id,
    type: 'order_created',
    title: `Order ${orderNumber} created`,
    message: 'Your order has been saved. Complete payment to send it to our studio.',
    link: `/dashboard/orders/${orderId}`,
    email: false,
  });
  return getOrderDetail(user, String(orderId));
}

/* ------------------------------------------------------------------ */
/* List / detail                                                       */
/* ------------------------------------------------------------------ */

export interface ListOrdersQuery {
  page: number;
  limit: number;
  status?: OrderStatus[];
  q?: string;
  customer?: string;
  category?: string;
  from?: Date;
  to?: Date;
  archived?: 'true' | 'false' | 'all';
  paymentStatus?: string;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function listOrders(user: AuthUser, query: ListOrdersQuery) {
  const filter: Record<string, unknown> = {};
  if (query.status?.length) filter.status = { $in: query.status };
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (user.role === 'admin') {
    if (query.customer) filter.customer = toObjectId(query.customer, 'Customer');
    if (query.category) filter.categorySlugs = query.category;
    if (query.q) {
      const rx = new RegExp(escapeRegex(query.q.trim()), 'i');
      filter.$or = [{ orderNumber: rx }, { 'customerDetails.email': rx }, { 'customerDetails.name': rx }, { 'customerDetails.company': rx }];
    }
    const archived = query.archived ?? 'false';
    if (archived === 'true') filter.archivedAt = { $exists: true };
    else if (archived === 'false') filter.archivedAt = { $exists: false };
  } else {
    // Customers only ever see their own orders (archive is an admin housekeeping flag).
    filter.customer = new Types.ObjectId(user.id);
    if (query.q) filter.orderNumber = new RegExp(escapeRegex(query.q.trim()), 'i');
  }
  if (query.from || query.to) {
    filter.createdAt = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lte: query.to } : {}) };
  }
  const skip = (query.page - 1) * query.limit;
  const q = Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit);
  if (user.role === 'admin') q.populate('customer', 'name email company');
  const [rows, total] = await Promise.all([q.lean(), Order.countDocuments(filter)]);
  const data = rows.map((o) => (user.role === 'admin' ? { ...o, allowedTransitions: allowedTransitions(o, 'admin') } : o));
  return { data, meta: pageMeta(query.page, query.limit, total) };
}

/** Signed preview for each item: latest proof preview > design thumbnail > upload preview. */
async function itemPreviews(items: { _id: unknown; proof?: unknown; design?: unknown; artworkFiles?: unknown[] }[]) {
  const out = new Map<string, string>();
  const byProof = await latestPreviewUrls(items.map((i) => i.proof).filter(Boolean));
  const designIds = items.map((i) => i.design).filter(Boolean);
  const designs = designIds.length ? await Design.find({ _id: { $in: designIds } }).select('thumbnail').lean() : [];
  const artIds = items.flatMap((i) => (i.artworkFiles ?? []).slice(0, 1));
  const arts = artIds.length ? await ArtworkFile.find({ _id: { $in: artIds } }).select('preview').lean() : [];
  for (const it of items) {
    try {
      const fromProof = it.proof ? byProof.get(String(it.proof)) : undefined;
      if (fromProof) {
        out.set(String(it._id), fromProof);
        continue;
      }
      const d = designs.find((x) => String(x._id) === String(it.design));
      if (d?.thumbnail?.key) {
        out.set(String(it._id), await signedUrl(d.thumbnail));
        continue;
      }
      const a = arts.find((x) => String(x._id) === String(it.artworkFiles?.[0]));
      if (a?.preview?.supported && a.preview.key) out.set(String(it._id), await signedUrl({ bucket: a.preview.bucket, key: a.preview.key }));
    } catch (err) {
      logger.debug({ err }, 'item preview unavailable');
    }
  }
  return out;
}

export async function getOrderDetail(user: AuthUser, id: string) {
  const order = await Order.findById(toObjectId(id, 'Order')).populate('customer', 'name email company phone').lean();
  if (!order) throw ApiError.notFound('Order');
  const ownerId = (order.customer as unknown as { _id?: unknown })?._id ?? order.customer;
  assertOwnerOrAdmin(user, ownerId, 'Order');
  const items = await OrderItem.find({ order: order._id }).sort({ lineNumber: 1 }).lean();
  const previews = await itemPreviews(items);
  const invoice = await invoiceRefForOrder(order._id);
  return {
    ...order,
    items: items.map((it) => ({ ...it, previewUrl: previews.get(String(it._id)) })),
    invoice: invoice ?? null,
    ...(user.role === 'admin' ? { allowedTransitions: allowedTransitions(order, 'admin') } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Cancel                                                              */
/* ------------------------------------------------------------------ */

export async function cancelOrder(user: AuthUser, id: string, reason?: string) {
  const order = await Order.findById(toObjectId(id, 'Order')).lean();
  if (!order) throw ApiError.notFound('Order');
  assertOwnerOrAdmin(user, order.customer, 'Order');
  if (user.role === 'customer' && order.status !== 'QUOTE') {
    throw new ApiError(409, 'CANCEL_NOT_ALLOWED', 'Paid orders can only be cancelled by our team - please contact us');
  }
  await transition(order._id, 'CANCELLED', user, reason ?? (user.role === 'customer' ? 'Cancelled by customer' : 'Cancelled by admin'));
  // Expire any open Stripe Checkout so it can no longer be paid (best-effort, lazy import avoids a cycle).
  if (order.stripeCheckoutSessionId && order.paymentStatus !== 'paid') {
    const { expireCheckoutSession } = await import('./payment.service');
    await expireCheckoutSession(order.stripeCheckoutSessionId);
  }
  return getOrderDetail(user, id);
}

/* ------------------------------------------------------------------ */
/* Reorder                                                             */
/* ------------------------------------------------------------------ */

/**
 * One-click reorder: clones each line's configuration and the artwork snapshot of its APPROVED
 * proof version (falls back to the line's last artwork when it was never approved), re-prices it
 * with current pricing and clones the CSV data set. The new order starts in QUOTE; after payment
 * proof v1 of unchanged lines is auto-approved as `reorder_carryover` (see proof.service).
 */
export async function reorder(user: AuthUser, orderId: string) {
  const src = await Order.findById(toObjectId(orderId, 'Order')).lean();
  if (!src) throw ApiError.notFound('Order');
  assertOwnerOrAdmin(user, src.customer, 'Order');
  if (src.paymentStatus !== 'paid') throw new ApiError(409, 'REORDER_NOT_AVAILABLE', 'Only paid orders can be reordered');
  const srcItems = await OrderItem.find({ order: src._id }).sort({ lineNumber: 1 }).lean();
  if (!srcItems.length) throw new ApiError(409, 'REORDER_NOT_AVAILABLE', 'The order has no items');

  const owner: AuthUser =
    user.role === 'admin' && String(src.customer) !== user.id
      ? await (async () => {
          const u = await User.findById(src.customer).lean();
          if (!u) throw ApiError.notFound('Customer');
          return { id: String(u._id), role: 'customer', email: u.email, name: u.name } as AuthUser;
        })()
      : user;

  const prepared: {
    src: (typeof srcItems)[number];
    q: PriceQuote;
    product: ProductWithCategory;
    snapshot: DesignSnapshot;
    cfgInput: { widthMm: number; heightMm: number; quantity: number; materialId?: string; finishId?: string; options: Record<string, string | number | boolean> };
    csvSource: unknown;
    artworkFiles: unknown[];
  }[] = [];
  for (const [i, it] of srcItems.entries()) {
    try {
      const approved = it.approvedProofVersion ? await ProofVersion.findById(it.approvedProofVersion).lean() : null;
      const snapshot = (approved?.designSnapshot ?? it.designSnapshot) as DesignSnapshot | undefined;
      if (!snapshot) throw new ApiError(422, 'NO_ARTWORK', 'The original line has no artwork to reuse');
      const product = await loadProduct(String(it.product));
      const c = it.configuration!;
      const cfgInput = {
        widthMm: c.widthMm,
        heightMm: c.heightMm,
        quantity: c.quantity,
        materialId: c.material ? String(c.material) : undefined,
        finishId: c.finish ? String(c.finish) : undefined,
        options: (c.options ?? {}) as Record<string, string | number | boolean>,
      };
      const q = await quote({ productId: String(it.product), ...cfgInput });
      prepared.push({
        src: it,
        q,
        product,
        snapshot,
        cfgInput,
        csvSource: approved?.csvJob ?? it.csvJob,
        artworkFiles: approved?.artworkFiles?.length ? approved.artworkFiles : it.artworkFiles,
      });
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 422) {
        throw new ApiError(422, err.code, `Item ${i + 1} can no longer be ordered as configured: ${err.message}`, err.details);
      }
      atItem(i, err);
    }
  }

  const prefix = (await getSetting<string>('orderPrefix')) || 'DH';
  const orderNumber = await nextNumber(prefix, 'order');
  const totals = aggregateTotals(prepared.map((p) => p.q));
  const newId = new Types.ObjectId();
  const itemIds = prepared.map(() => new Types.ObjectId());
  await withTransaction(async (session) => {
    await Order.create(
      [
        {
          _id: newId,
          orderNumber,
          customer: src.customer,
          status: 'QUOTE',
          statusHistory: [{ from: null, to: 'QUOTE', by: user.id, byRole: user.role, note: `Reorder of ${src.orderNumber}`, at: new Date() }],
          paymentStatus: 'unpaid',
          currency: prepared[0]?.q.currency ?? src.currency,
          totals,
          itemCount: prepared.length,
          categorySlugs: [...new Set(prepared.map((p) => p.product.category?.slug).filter(Boolean))],
          customerDetails: src.customerDetails,
          notes: src.notes,
          reorderOf: src._id,
        },
      ],
      { session },
    );
    await OrderItem.insertMany(
      prepared.map((p, i) => ({
        _id: itemIds[i],
        order: newId,
        customer: src.customer,
        lineNumber: i + 1,
        product: p.product._id,
        productSnapshot: productSnapshotOf(p.product),
        configuration: configurationOf(p.cfgInput, p.q),
        pricing: p.q,
        lineTotal: p.q.net,
        artworkSource: p.src.artworkSource,
        design: p.src.design,
        designSnapshot: p.snapshot,
        artworkFiles: p.artworkFiles,
        reorderOfItem: p.src._id,
      })),
      { session },
    );
  });

  try {
    for (const [i, p] of prepared.entries()) {
      if (!p.csvSource) continue;
      try {
        const cloned = await cloneCsvJob(String(p.csvSource));
        await attachCsvJobToOrderItem(cloned, String(newId), String(itemIds[i]), owner);
        await OrderItem.updateOne({ _id: itemIds[i] }, { $set: { csvJob: cloned } });
      } catch (err) {
        atItem(i, err);
      }
    }
  } catch (err) {
    await discardOrder(newId);
    throw err;
  }

  await audit({
    actor: user,
    action: 'order.reordered',
    entityType: 'Order',
    entityId: newId,
    summary: `${orderNumber} created as a reorder of ${src.orderNumber}`,
    meta: { sourceOrder: String(src._id), oldTotal: src.totals?.total, newTotal: totals.total },
  });
  await notify({
    userId: src.customer,
    type: 'order_created',
    title: `Reorder ${orderNumber} ready for payment`,
    message: `We copied your approved artwork and configuration from ${src.orderNumber} and re-priced it at today's rates.`,
    link: `/dashboard/orders/${newId}`,
    email: false,
  });
  return getOrderDetail(owner, String(newId));
}

/* ------------------------------------------------------------------ */
/* Artwork revision                                                    */
/* ------------------------------------------------------------------ */

const REVISABLE: OrderStatus[] = ['QUOTE', 'ORDER', 'ARTWORK', 'PROOF'];

/** Replace an item's artwork (before approval). Paid orders get a new proof version immediately. */
export async function reviseItemArtwork(
  user: AuthUser,
  orderId: string,
  itemId: string,
  input: { designId?: string; artworkFileIds?: string[] },
) {
  const order = await Order.findById(toObjectId(orderId, 'Order')).lean();
  if (!order) throw ApiError.notFound('Order');
  assertOwnerOrAdmin(user, order.customer, 'Order');
  const item = await OrderItem.findOne({ _id: toObjectId(itemId, 'Order item'), order: order._id }).lean();
  if (!item) throw ApiError.notFound('Order item');
  if (!REVISABLE.includes(order.status as OrderStatus)) {
    throw new ApiError(409, 'ARTWORK_LOCKED', `Artwork cannot be changed while the order is ${order.status}`);
  }
  if (item.proofState === 'approved') {
    throw new ApiError(409, 'PROOF_ALREADY_APPROVED', 'This item has an approved proof; contact us to change approved artwork');
  }
  const cfg = { productId: String(item.product), widthMm: item.configuration!.widthMm, heightMm: item.configuration!.heightMm };
  const snapshot = input.designId ? await snapshotFromDesign(input.designId, user, cfg) : await snapshotFromUploads(input.artworkFileIds!, user, cfg);
  await OrderItem.updateOne(
    { _id: item._id },
    {
      $set: {
        artworkSource: input.designId ? 'designer' : 'upload',
        designSnapshot: snapshot,
        artworkFiles: input.artworkFileIds?.length ? input.artworkFileIds : snapshotArtworkIds(snapshot),
        ...(input.designId ? { design: input.designId } : {}),
      },
      ...(input.designId ? {} : { $unset: { design: 1 } }),
    },
  );
  await audit({
    actor: user,
    action: 'order.artwork_revised',
    entityType: 'OrderItem',
    entityId: item._id,
    summary: `${order.orderNumber} line ${item.lineNumber}: artwork replaced`,
  });
  let version = null;
  if (order.paymentStatus === 'paid' && order.status !== 'QUOTE') {
    version = await issueVersion({
      itemId: String(item._id),
      actor: { id: user.id, role: user.role },
      notes: user.role === 'customer' ? 'Customer supplied revised artwork' : undefined,
    });
  }
  const detail = await getOrderDetail(user, orderId);
  return { order: detail, proofVersion: version ? { _id: version._id, version: version.version, checksum: version.checksum } : null };
}
