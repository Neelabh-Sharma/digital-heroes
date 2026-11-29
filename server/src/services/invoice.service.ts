/**
 * Invoices: created once per paid order (inside the payment transaction), numbered INV-YYYY-000001,
 * with Xero-shaped lines, and rendered to a PDF (pdf-lib) stored in the private `invoices` bucket.
 *
 * Note: the standard Helvetica font has no rupee glyph (U+20B9), so amounts are printed with the
 * ISO code ("INR 1,234.00") - which is also what accounting exports expect.
 */
import type { ClientSession } from 'mongoose';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { Invoice, Order, OrderItem, nextNumber, type IOrder } from '../models';
import type { AuthUser } from '../middleware/auth';
import { ApiError } from '../utils/ApiError';
import { assertOwnerOrAdmin, scopeToOwner, toObjectId } from '../utils/ownership';
import { pageMeta } from '../utils/response';
import { BUCKETS, signedUrl, storage } from './storage.service';
import { getSetting, getSettings } from './admin.service';
import { logger } from '../utils/logger';

type OrderDoc = Pick<IOrder, '_id' | 'orderNumber' | 'customer' | 'currency' | 'totals' | 'customerDetails'> & { paidAt?: Date | null };

/** "100 x Custom Vinyl Stickers - 50 x 50 mm, Gloss Vinyl, Matte Laminate, Shape: Circle" */
export function describeItem(item: {
  productSnapshot?: { name?: string | null } | null;
  configuration?: { widthMm: number; heightMm: number; materialName?: string | null; finishName?: string | null; optionLabels?: unknown } | null;
}) {
  const c = item.configuration ?? { widthMm: 0, heightMm: 0 };
  const parts = [`${c.widthMm} x ${c.heightMm} mm`];
  if (c.materialName) parts.push(c.materialName);
  if (c.finishName) parts.push(c.finishName);
  const labels = (c.optionLabels ?? {}) as Record<string, string>;
  for (const [k, v] of Object.entries(labels)) if (v) parts.push(`${k}: ${v}`);
  return `${item.productSnapshot?.name ?? 'Custom print'} - ${parts.join(', ')}`;
}

/** Build the invoice document for a paid order. Call inside the payment transaction. */
export async function createInvoiceForOrder(order: OrderDoc, session?: ClientSession) {
  const existing = await Invoice.findOne({ order: order._id }).session(session ?? null);
  if (existing) return existing;
  const items = await OrderItem.find({ order: order._id }).sort({ lineNumber: 1 }).session(session ?? null).lean();
  const prefix = (await getSetting<string>('invoicePrefix')) || 'INV';
  const dueDays = Number((await getSetting<number>('invoiceDueDays')) ?? 0);
  const settings = await getSettings();
  const issuedAt = order.paidAt ? new Date(order.paidAt) : new Date();
  const totals = order.totals!;

  const lines = items.map((it) => {
    const p = it.pricing as { subtotal: number; discount: { amount: number }; net: number; tax: { amount: number } };
    const qty = it.configuration!.quantity;
    return {
      description: describeItem(it),
      quantity: qty,
      // Xero UnitAmount (ex tax, after discount); minor units with 2 decimals => 4 decimals in major units.
      unitAmount: Math.round((p.net / qty) * 100) / 100,
      discountAmount: p.discount?.amount ?? 0,
      lineAmount: p.net,
      taxAmount: p.tax?.amount ?? 0,
      accountCode: '200',
      taxType: 'OUTPUT',
      itemCode: (it.productSnapshot?.slug ?? '').slice(0, 30) || undefined,
    };
  });
  const invoiceNumber = await nextNumber(prefix, 'invoice');
  const [inv] = await Invoice.create(
    [
      {
        invoiceNumber,
        order: order._id,
        customer: order.customer,
        issuedAt,
        dueAt: new Date(issuedAt.getTime() + dueDays * 86400_000),
        status: 'paid',
        currency: order.currency,
        lines,
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        taxRate: totals.taxRate,
        taxLabel: totals.taxLabel ?? 'GST',
        billingDetails: {
          customer: order.customerDetails,
          seller: {
            name: settings.businessName,
            address: settings.businessAddress,
            gstin: settings.gstin,
            email: settings.supportEmail,
          },
          orderNumber: order.orderNumber,
        },
      },
    ],
    { session },
  );
  return inv;
}

/* ------------------------------------------------------------------ */
/* PDF                                                                 */
/* ------------------------------------------------------------------ */

export function formatAmount(minor: number, currency = 'inr') {
  const v = (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency.toUpperCase()} ${v}`;
}

/** WinAnsi-safe text for the standard fonts (strip characters Helvetica cannot encode). */
const safe = (s: unknown) =>
  String(s ?? '')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/₹/g, 'INR ')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '');

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = safe(text).split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

export async function renderInvoicePdf(invoiceId: unknown): Promise<Buffer> {
  const inv = await Invoice.findById(invoiceId).lean();
  if (!inv) throw ApiError.notFound('Invoice');
  const bd = (inv.billingDetails ?? {}) as {
    customer?: { name?: string; email?: string; company?: string; phone?: string; address?: Record<string, string> };
    seller?: { name?: string; address?: string; gstin?: string; email?: string };
    orderNumber?: string;
  };
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Invoice ${inv.invoiceNumber}`);
  pdf.setAuthor(safe(bd.seller?.name ?? 'Digital Heroes'));
  pdf.setCreationDate(new Date(inv.issuedAt ?? Date.now()));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.11, 0.13, 0.19);
  const muted = rgb(0.42, 0.45, 0.5);
  const copper = rgb(0.78, 0.39, 0.18);

  let page: PDFPage = pdf.addPage([595.28, 841.89]); // A4
  const M = 48;
  let y = 841.89 - M;
  const text = (s: string, x: number, size = 10, f = font, color = ink) => page.drawText(safe(s), { x, y, size, font: f, color });
  const right = (s: string, xRight: number, size = 10, f = font, color = ink) =>
    page.drawText(safe(s), { x: xRight - f.widthOfTextAtSize(safe(s), size), y, size, font: f, color });

  text('DIGITAL HEROES', M, 9, bold, copper);
  right('TAX INVOICE', 595.28 - M, 18, bold);
  y -= 18;
  text(bd.seller?.name ?? 'Digital Heroes Print Co.', M, 12, bold);
  y -= 14;
  for (const l of wrap(bd.seller?.address ?? '', font, 9, 260)) {
    text(l, M, 9, font, muted);
    y -= 12;
  }
  if (bd.seller?.gstin) {
    text(`GSTIN: ${bd.seller.gstin}`, M, 9, font, muted);
    y -= 12;
  }
  if (bd.seller?.email) {
    text(bd.seller.email, M, 9, font, muted);
    y -= 12;
  }

  // Meta block (right)
  let metaY = 841.89 - M - 40;
  const meta = (k: string, v: string) => {
    page.drawText(safe(k), { x: 360, y: metaY, size: 9, font, color: muted });
    page.drawText(safe(v), { x: 450, y: metaY, size: 9, font: bold, color: ink });
    metaY -= 14;
  };
  meta('Invoice no.', inv.invoiceNumber);
  meta('Order no.', bd.orderNumber ?? '');
  meta('Issue date', new Date(inv.issuedAt ?? Date.now()).toISOString().slice(0, 10));
  meta('Due date', new Date(inv.dueAt ?? inv.issuedAt ?? Date.now()).toISOString().slice(0, 10));
  meta('Status', String(inv.status).toUpperCase());

  y = Math.min(y, metaY) - 18;
  text('BILL TO', M, 8, bold, muted);
  y -= 14;
  const c = bd.customer ?? {};
  const addr = c.address ?? {};
  for (const l of [c.name, c.company, c.email, c.phone, addr.line1, addr.line2, [addr.city, addr.state, addr.postalCode].filter(Boolean).join(', '), addr.country].filter(
    (v) => v && String(v).trim(),
  )) {
    text(String(l), M, 10);
    y -= 13;
  }

  // Lines table
  y -= 14;
  const cols = { desc: M, qty: 340, unit: 420, amount: 595.28 - M };
  const header = () => {
    page.drawRectangle({ x: M - 6, y: y - 6, width: 595.28 - 2 * M + 12, height: 20, color: rgb(0.96, 0.95, 0.93) });
    text('Description', cols.desc, 9, bold);
    right('Qty', cols.qty + 30, 9, bold);
    right('Unit (ex tax)', cols.unit + 70, 9, bold);
    right(`Amount (${inv.currency.toUpperCase()})`, cols.amount, 9, bold);
    y -= 22;
  };
  header();
  for (const line of inv.lines) {
    const descLines = wrap(line.description, font, 9, 280);
    if (y - descLines.length * 12 < 160) {
      page = pdf.addPage([595.28, 841.89]);
      y = 841.89 - M;
      header();
    }
    right(String(line.quantity), cols.qty + 30, 9);
    right((line.unitAmount / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 }), cols.unit + 70, 9);
    right((line.lineAmount / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), cols.amount, 9);
    for (const dl of descLines) {
      text(dl, cols.desc, 9);
      y -= 12;
    }
    if (line.discountAmount) {
      text(`Includes volume discount of ${formatAmount(line.discountAmount, inv.currency)}`, cols.desc, 8, font, muted);
      y -= 11;
    }
    y -= 6;
    page.drawLine({ start: { x: M - 6, y: y + 4 }, end: { x: 595.28 - M + 6, y: y + 4 }, thickness: 0.5, color: rgb(0.88, 0.86, 0.82) });
    y -= 6;
  }

  // Totals
  y -= 8;
  const total = (k: string, v: string, strong = false) => {
    page.drawText(safe(k), { x: 360, y, size: strong ? 11 : 9, font: strong ? bold : font, color: strong ? ink : muted });
    right(v, cols.amount, strong ? 11 : 9, strong ? bold : font);
    y -= strong ? 18 : 14;
  };
  total('Subtotal', formatAmount(inv.subtotal, inv.currency));
  if (inv.discount) total('Volume discount', `- ${formatAmount(inv.discount, inv.currency)}`);
  total('Net (ex tax)', formatAmount(inv.subtotal - inv.discount, inv.currency));
  total(`${inv.taxLabel ?? 'Tax'} ${Math.round((inv.taxRate ?? 0) * 10000) / 100}%`, formatAmount(inv.tax, inv.currency));
  total('Total paid', formatAmount(inv.total, inv.currency), true);

  if (inv.status === 'paid') {
    page.drawText('PAID', { x: M, y: y + 20, size: 28, font: bold, color: rgb(0.17, 0.42, 0.3), opacity: 0.85 });
  }
  page.drawText(safe('Thank you for your business. Prices in Indian Rupees (INR). This is a computer-generated invoice.'), {
    x: M,
    y: 40,
    size: 8,
    font,
    color: muted,
  });
  return Buffer.from(await pdf.save());
}

/** Render + store the invoice PDF and record its storage reference. */
export async function generateInvoicePdf(invoiceId: unknown) {
  const inv = await Invoice.findById(invoiceId);
  if (!inv) throw ApiError.notFound('Invoice');
  const buf = await renderInvoicePdf(inv._id);
  const year = new Date(inv.issuedAt ?? Date.now()).getFullYear();
  const stored = await storage().put(BUCKETS.invoices, `${year}/${inv.invoiceNumber}.pdf`, buf, 'application/pdf');
  inv.pdf = { bucket: stored.bucket, key: stored.key };
  await inv.save();
  return inv;
}

/* ------------------------------------------------------------------ */
/* Read                                                                */
/* ------------------------------------------------------------------ */

export async function listInvoices(user: AuthUser, query: { page: number; limit: number; order?: string }) {
  const filter: Record<string, unknown> = scopeToOwner(user, {}, 'customer');
  if (query.order) filter.order = toObjectId(query.order, 'Order');
  const skip = (query.page - 1) * query.limit;
  const [data, total] = await Promise.all([
    Invoice.find(filter).sort({ issuedAt: -1 }).skip(skip).limit(query.limit).select('-pdf').populate('order', 'orderNumber status').lean(),
    Invoice.countDocuments(filter),
  ]);
  return { data, meta: pageMeta(query.page, query.limit, total) };
}

export async function getInvoice(user: AuthUser, id: string) {
  const inv = await Invoice.findById(toObjectId(id, 'Invoice')).select('-pdf').populate('order', 'orderNumber status').lean();
  if (!inv) throw ApiError.notFound('Invoice');
  assertOwnerOrAdmin(user, inv.customer, 'Invoice');
  return inv;
}

export async function invoiceDownloadUrl(user: AuthUser, id: string) {
  let inv = await Invoice.findById(toObjectId(id, 'Invoice'));
  if (!inv) throw ApiError.notFound('Invoice');
  assertOwnerOrAdmin(user, inv.customer, 'Invoice');
  if (!inv.pdf?.key) {
    // PDF generation is best-effort at payment time; (re)create it lazily if missing.
    try {
      inv = await generateInvoicePdf(inv._id);
    } catch (err) {
      logger.error({ err, invoiceId: id }, 'Invoice PDF generation failed');
      throw new ApiError(500, 'INVOICE_PDF_FAILED', 'Could not generate the invoice PDF');
    }
  }
  return { url: await signedUrl(inv.pdf!, `${inv.invoiceNumber}.pdf`), fileName: `${inv.invoiceNumber}.pdf` };
}

/** Lookup used by order detail. */
export const invoiceRefForOrder = (orderId: unknown) => Invoice.findOne({ order: orderId }).select('invoiceNumber status total').lean();

/** For tests / scripts: ensure an order exists before invoicing. */
export async function invoiceForPaidOrder(orderId: unknown) {
  const order = await Order.findById(orderId).lean();
  if (!order) throw ApiError.notFound('Order');
  return createInvoiceForOrder(order as OrderDoc);
}
