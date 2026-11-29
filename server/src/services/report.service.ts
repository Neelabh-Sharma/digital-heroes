/**
 * Reporting (admin): KPIs over paid orders and a Xero-compatible invoice export.
 * Revenue = tax-inclusive totals of paid, non-cancelled orders, bucketed by paidAt.
 */
import { Invoice, Order, OrderItem, ORDER_STATUSES, type OrderStatus } from '../models';

export interface Range {
  from: Date;
  to: Date;
}

const DAY = 86400_000;

export function resolveRange(from?: Date, to?: Date): Range {
  const end = to ?? new Date();
  const start = from ?? new Date(end.getTime() - 29 * DAY);
  const s = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  // `to` is inclusive of the whole day
  const e = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate(), 23, 59, 59, 999));
  return { from: s, to: e };
}

const paidMatch = (r: Range) => ({ paymentStatus: 'paid', status: { $ne: 'CANCELLED' }, paidAt: { $gte: r.from, $lte: r.to } });

export async function summary(fromQ?: Date, toQ?: Date) {
  const range = resolveRange(fromQ, toQ);
  const created = { createdAt: { $gte: range.from, $lte: range.to } };

  const [ordersCount, paidAgg, byStatusAgg, byCategoryAgg, byDayAgg, topAgg, producedAgg] = await Promise.all([
    Order.countDocuments(created),
    Order.aggregate<{ paidOrders: number; revenue: number; tax: number; customers: unknown[] }>([
      { $match: paidMatch(range) },
      { $group: { _id: null, paidOrders: { $sum: 1 }, revenue: { $sum: '$totals.total' }, tax: { $sum: '$totals.tax' }, customers: { $addToSet: '$customer' } } },
    ]),
    Order.aggregate<{ _id: OrderStatus; count: number }>([{ $match: created }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    OrderItem.aggregate<{ _id: string; categoryName: string; orders: unknown[]; items: number; quantity: number; revenue: number; completedItems: number }>([
      ...joinPaidOrders(range),
      {
        $group: {
          _id: '$productSnapshot.categorySlug',
          categoryName: { $first: '$productSnapshot.categoryName' },
          orders: { $addToSet: '$order' },
          items: { $sum: 1 },
          quantity: { $sum: '$configuration.quantity' },
          revenue: { $sum: '$pricing.total' },
          completedItems: { $sum: { $cond: [{ $eq: ['$o.status', 'COMPLETED'] }, 1, 0] } },
        },
      },
      { $sort: { revenue: -1 } },
    ]),
    Order.aggregate<{ _id: string; revenue: number; orders: number }>([
      { $match: paidMatch(range) },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt' } }, revenue: { $sum: '$totals.total' }, orders: { $sum: 1 } } },
    ]),
    OrderItem.aggregate<{ _id: unknown; name: string; quantity: number; revenue: number }>([
      ...joinPaidOrders(range),
      { $group: { _id: '$product', name: { $first: '$productSnapshot.name' }, quantity: { $sum: '$configuration.quantity' }, revenue: { $sum: '$pricing.total' } } },
      { $sort: { revenue: -1 } },
      { $limit: 10 },
    ]),
    OrderItem.aggregate<{ quantity: number }>([
      ...joinPaidOrders(range),
      { $match: { 'o.status': 'COMPLETED' } },
      { $group: { _id: null, quantity: { $sum: '$configuration.quantity' } } },
    ]),
  ]);

  const paid = paidAgg[0];
  const revenue = paid?.revenue ?? 0;
  const paidOrders = paid?.paidOrders ?? 0;
  const dayMap = new Map(byDayAgg.map((d) => [d._id, d]));
  const revenueByDay: { date: string; revenue: number; orders: number }[] = [];
  for (let t = range.from.getTime(), n = 0; t <= range.to.getTime() && n < 400; t += DAY, n++) {
    const date = new Date(t).toISOString().slice(0, 10);
    const d = dayMap.get(date);
    revenueByDay.push({ date, revenue: d?.revenue ?? 0, orders: d?.orders ?? 0 });
  }
  const statusMap = new Map(byStatusAgg.map((s) => [s._id, s.count]));

  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    totals: {
      orders: ordersCount,
      paidOrders,
      revenue,
      tax: paid?.tax ?? 0,
      averageOrderValue: paidOrders ? Math.round(revenue / paidOrders) : 0,
      itemsProduced: producedAgg[0]?.quantity ?? 0,
      customers: paid?.customers.length ?? 0,
    },
    byStatus: ORDER_STATUSES.map((status) => ({ status, count: statusMap.get(status) ?? 0 })),
    byCategory: byCategoryAgg.map((c) => ({
      categorySlug: c._id ?? 'uncategorised',
      categoryName: c.categoryName ?? c._id ?? 'Uncategorised',
      orders: c.orders.length,
      items: c.items,
      quantity: c.quantity,
      revenue: c.revenue,
      completedItems: c.completedItems,
    })),
    revenueByDay,
    topProducts: topAgg.map((p) => ({ productId: String(p._id), name: p.name, quantity: p.quantity, revenue: p.revenue })),
  };
}

/** Items joined to their order, restricted to paid, non-cancelled orders paid in range (as field `o`). */
function joinPaidOrders(range: Range) {
  return [
    { $lookup: { from: Order.collection.name, localField: 'order', foreignField: '_id', as: 'o' } },
    { $unwind: '$o' },
    { $match: { 'o.paymentStatus': 'paid', 'o.status': { $ne: 'CANCELLED' }, 'o.paidAt': { $gte: range.from, $lte: range.to } } },
  ];
}

/* ------------------------------------------------------------------ */
/* Xero export                                                         */
/* ------------------------------------------------------------------ */

export const XERO_COLUMNS = [
  'ContactName',
  'EmailAddress',
  'InvoiceNumber',
  'InvoiceDate',
  'DueDate',
  'Description',
  'Quantity',
  'UnitAmount',
  'AccountCode',
  'TaxType',
  'Currency',
] as const;

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  // Neutralise spreadsheet formula injection, then quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** DD/MM/YYYY - the date format of an Indian Xero organisation. */
const xeroDate = (d: Date | string | null | undefined) => {
  const x = new Date(d ?? Date.now());
  return `${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${x.getUTCFullYear()}`;
};

/** Major units with up to 4 decimals (Xero UnitAmount precision). */
const major = (minor: number) => (Math.round(minor * 100) / 10000).toFixed(4).replace(/(\.\d{2}\d*?)0+$/, '$1');

/**
 * One row per invoice line (Xero "Sales invoice" import). UnitAmount is tax-EXCLUSIVE after volume
 * discount, so import with "Amounts are: Tax Exclusive"; TaxType applies the GST rate in Xero.
 */
export async function xeroExportCsv(fromQ?: Date, toQ?: Date) {
  const range = resolveRange(fromQ, toQ);
  const invoices = await Invoice.find({ issuedAt: { $gte: range.from, $lte: range.to }, status: { $ne: 'void' } }).sort({ issuedAt: 1 }).lean();
  const rows: string[] = [XERO_COLUMNS.join(',')];
  for (const inv of invoices) {
    const cust = ((inv.billingDetails as { customer?: { name?: string; company?: string; email?: string } })?.customer ?? {}) as {
      name?: string;
      company?: string;
      email?: string;
    };
    for (const line of inv.lines) {
      rows.push(
        [
          cust.company || cust.name || 'Customer',
          cust.email ?? '',
          inv.invoiceNumber,
          xeroDate(inv.issuedAt),
          xeroDate(inv.dueAt ?? inv.issuedAt),
          line.description,
          line.quantity,
          major(line.unitAmount),
          line.accountCode ?? '200',
          line.taxType ?? 'OUTPUT',
          inv.currency.toUpperCase(),
        ]
          .map(csvCell)
          .join(','),
      );
    }
  }
  const stamp = (d: Date) => d.toISOString().slice(0, 10);
  return { csv: rows.join('\r\n') + '\r\n', fileName: `xero-invoices-${stamp(range.from)}-to-${stamp(range.to)}.csv`, count: invoices.length };
}
