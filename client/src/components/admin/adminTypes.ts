/**
 * Client-side shapes for admin endpoints that `types/api.ts` does not pin down exactly.
 * Normalisers below accept the plausible server variants so the UI stays stable while S1/S2/S3 settle.
 */
import type { Order, OrderStatus, ProofState, User } from '@/types/api';
import { refId } from '@/components/dashboard/lib';

/** GET /admin/customers row (User + aggregates). */
export interface AdminCustomer extends Partial<User> {
  _id: string;
  id?: string;
  name: string;
  email: string;
  isActive?: boolean;
  orderCount?: number;
  totalSpent?: number;
  lastOrderAt?: string;
  lastLoginAt?: string;
  createdAt?: string;
}

export interface CustomerDetail {
  customer: AdminCustomer;
  orders: Order[];
  stats?: { orderCount?: number; totalSpent?: number; [k: string]: unknown };
}

/** GET /admin/customers/:id may return `{ customer, orders, stats }` or the user doc with `orders` inline. */
export function normaliseCustomerDetail(raw: unknown): CustomerDetail {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (r.customer && typeof r.customer === 'object') {
    return { customer: r.customer as AdminCustomer, orders: (r.orders as Order[]) ?? [], stats: r.stats as CustomerDetail['stats'] };
  }
  const { orders, stats, ...rest } = r;
  return { customer: rest as unknown as AdminCustomer, orders: (orders as Order[]) ?? [], stats: stats as CustomerDetail['stats'] };
}

/** Normalised production-queue card. */
export interface QueueCard {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  customerName?: string;
  productionReady: boolean;
  createdAt?: string;
  total?: number;
  currency?: string;
  /** item totals from the queue endpoint (approved = items with an approved proof) */
  itemCount?: number;
  approvedCount?: number;
  /** every unlocked item has print-ready files */
  filesReady?: boolean;
  items: { id: string; lineNumber?: number; productName: string; proofState?: ProofState; locked?: boolean; fileCount?: number; filesGenerated?: boolean }[];
}

type AnyRec = Record<string, unknown>;

/**
 * GET /production/queue - accepted shapes: `QueueOrder[]`, `{ orders: QueueOrder[] }`, `{ items: QueueItem[] }`
 * (flat items carrying order info, grouped here by order) or `{ PROOF: [...], PRODUCTION: [...] }`.
 */
export function normaliseQueue(raw: unknown): QueueCard[] {
  if (!raw) return [];
  let list: AnyRec[] = [];
  if (Array.isArray(raw)) list = raw as AnyRec[];
  else {
    const r = raw as AnyRec;
    if (Array.isArray(r.orders)) list = r.orders as AnyRec[];
    else if (Array.isArray(r.items)) return groupFlatItems(r.items as AnyRec[]);
    else list = Object.values(r).filter(Array.isArray).flat() as AnyRec[];
  }
  // A flat list of items (no nested items array, but an order ref) -> group.
  if (list.length && !Array.isArray(list[0].items) && (list[0].order || list[0].orderId) && !list[0].orderNumber) return groupFlatItems(list);
  return list.map(toCard);
}

function toCard(o: AnyRec): QueueCard {
  const customer = o.customer as AnyRec | undefined;
  const details = o.customerDetails as AnyRec | undefined;
  const totals = o.totals as AnyRec | undefined;
  const items = (Array.isArray(o.items) ? o.items : []) as AnyRec[];
  return {
    orderId: String(o.orderId ?? o._id ?? refId(o.order) ?? ''),
    orderNumber: String(o.orderNumber ?? '-'),
    status: (o.status as OrderStatus) ?? 'PROOF',
    customerName: (o.customerName as string) ?? (customer?.name as string) ?? (details?.name as string),
    productionReady: Boolean(o.productionReady ?? o.ready),
    createdAt: (o.createdAt as string) ?? (o.paidAt as string),
    total: (totals?.total as number) ?? (o.total as number),
    currency: o.currency as string,
    itemCount: (o.itemCount as number | undefined) ?? (items.length || undefined),
    approvedCount: (o.approvedCount as number | undefined) ?? (items.length ? items.filter((i) => i.proofState === 'approved' || i.approved === true).length : undefined),
    filesReady: o.filesReady as boolean | undefined,
    items: items.map((i) => ({
      id: String(i.orderItemId ?? i._id ?? ''),
      lineNumber: i.lineNumber as number,
      productName: String(i.productName ?? (i.productSnapshot as AnyRec | undefined)?.name ?? 'Item'),
      proofState: i.proofState as ProofState,
      locked: i.locked as boolean | undefined,
      fileCount: (i.fileCount as number) ?? (Array.isArray(i.files) ? i.files.length : undefined),
      filesGenerated: i.filesGenerated as boolean | undefined,
    })),
  };
}

function groupFlatItems(items: AnyRec[]): QueueCard[] {
  const map = new Map<string, QueueCard>();
  for (const i of items) {
    const order = (typeof i.order === 'object' ? i.order : {}) as AnyRec;
    const id = String(i.orderId ?? refId(i.order) ?? '');
    if (!map.has(id)) map.set(id, { ...toCard({ ...order, ...i, items: [] }), orderId: id, orderNumber: String(i.orderNumber ?? order.orderNumber ?? '-') });
    map.get(id)!.items.push(toCard({ items: [i] }).items[0]);
  }
  return [...map.values()];
}

/** PricingRule document (admin view). */
export interface PricingRuleDoc {
  _id: string;
  name: string;
  type: 'volume_discount' | 'tax';
  scope: 'global' | 'category' | 'product';
  category?: string | { _id: string; name: string };
  product?: string | { _id: string; name: string };
  tiers: { minQty: number; maxQty?: number; percent: number }[];
  taxRate?: number;
  taxLabel?: string;
  priority: number;
  isActive: boolean;
}

/** GET /pricing/rules may return rule docs (array or `{ rules }`) or the public summary `{ discountTiers, tax }`. */
export function normaliseRules(raw: unknown): { rules: PricingRuleDoc[]; summaryOnly?: { discountTiers?: PricingRuleDoc['tiers']; tax?: { rate: number; label: string } } } {
  if (Array.isArray(raw)) return { rules: raw as PricingRuleDoc[] };
  const r = (raw ?? {}) as AnyRec;
  if (Array.isArray(r.rules)) return { rules: r.rules as PricingRuleDoc[] };
  return { rules: [], summaryOnly: { discountTiers: r.discountTiers as PricingRuleDoc['tiers'], tax: r.tax as { rate: number; label: string } } };
}

/** GET/PATCH /admin/settings key/value map. */
export interface AdminSettings {
  businessName?: string;
  supportEmail?: string;
  businessAddress?: string;
  gstin?: string;
  proofWatermark?: string;
  invoicePrefix?: string;
  orderPrefix?: string;
  autoIssueProofs?: boolean;
  [k: string]: unknown;
}

/** Settings may arrive as a map or as `[{ key, value }]`. */
export function normaliseSettings(raw: unknown): AdminSettings {
  if (Array.isArray(raw)) return Object.fromEntries((raw as { key: string; value: unknown }[]).map((s) => [s.key, s.value]));
  const r = (raw ?? {}) as AnyRec;
  if (r.settings && typeof r.settings === 'object') return normaliseSettings(r.settings);
  return r as AdminSettings;
}
