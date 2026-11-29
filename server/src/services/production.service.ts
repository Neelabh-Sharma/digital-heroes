/**
 * Production file engine. Print files are rendered ONLY from the approved ProofVersion's
 * immutable designSnapshot (never the editable Design), stored in the private `production`
 * bucket under orders/<ORDERNO>/ with the OrderID_ProductType_Date_Output naming convention, and
 * recorded as ProductionFile documents. Customers can never reach these files.
 */
import { createHash } from 'crypto';
import type { Request } from 'express';
import { Types } from 'mongoose';
import type { AuthUser } from '../middleware/auth';
import { CSVJob, Order, OrderItem, ProductionFile, ProofVersion, type IProductionFile } from '../models';
import { ApiError } from '../utils/ApiError';
import { orderDirectory, productionFileName } from '../utils/naming';
import { toObjectId } from '../utils/ownership';
import { audit } from './audit.service';
import { processCsvJob, sampleVariables } from './csv.service';
import { loadAssets, renderPdf, renderPng, type DesignSnapshot } from './render';
import { BUCKETS, signedUrl, storage } from './storage.service';

type ItemDoc = InstanceType<typeof OrderItem>;

/** Why an item's production files are locked, or null when an approved proof is verified. */
async function lockReason(item: { approvedProofVersion?: unknown; proofState?: string | null; proof?: unknown; _id: unknown }) {
  if (!item.approvedProofVersion) {
    if (!item.proof || item.proofState === 'none') return 'No proof has been issued yet';
    if (item.proofState === 'changes_requested') return 'Customer requested changes to the proof';
    return 'Awaiting customer approval of the proof';
  }
  const pv = await ProofVersion.findById(item.approvedProofVersion).select('status orderItem version designSnapshot').lean();
  if (!pv || String(pv.orderItem) !== String(item._id)) return 'Approved proof version could not be found';
  if (pv.status !== 'approved') return `Proof v${pv.version} is ${pv.status}, not approved`;
  if (!pv.designSnapshot) return 'Approved proof has no artwork snapshot';
  return null;
}

async function approvedVersion(item: ItemDoc) {
  const reason = await lockReason(item);
  if (reason) throw ApiError.locked(`Production files are locked: ${reason}`);
  return (await ProofVersion.findById(item.approvedProofVersion).lean())!;
}

export function toProductionFileDto(f: IProductionFile | InstanceType<typeof ProductionFile>) {
  const o = (typeof (f as { toObject?: unknown }).toObject === 'function' ? (f as InstanceType<typeof ProductionFile>).toObject() : f) as IProductionFile;
  return {
    _id: o._id,
    order: o.order,
    orderItem: o.orderItem,
    proofVersion: o.proofVersion,
    kind: o.kind,
    fileName: o.fileName,
    contentType: o.contentType,
    sizeBytes: o.sizeBytes ?? 0,
    checksum: o.checksum,
    dpi: o.dpi ?? undefined,
    bleedMm: o.bleedMm ?? undefined,
    widthMm: o.widthMm ?? undefined,
    heightMm: o.heightMm ?? undefined,
    pageCount: o.pageCount ?? undefined,
    notes: o.notes ?? undefined,
    generatedAt: o.generatedAt,
    downloadCount: o.downloadCount ?? 0,
    lastDownloadedAt: o.lastDownloadedAt ?? undefined,
  };
}

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/**
 * Generates print-ready outputs for ONE order item from its APPROVED proof version snapshot:
 * PDF (bleed, crop marks, TrimBox/BleedBox, vector text) + PNG at product DPI (+ job ticket), and
 * for variable-data items the per-row ZIP + combined PDF. Throws 423 LOCKED without an approved
 * proof. Idempotent: regenerating replaces the item's previous files.
 */
export async function generateProductionFiles(orderItemId: string, actor?: AuthUser | null): Promise<IProductionFile[]> {
  const item = await OrderItem.findById(toObjectId(orderItemId, 'Order item'));
  if (!item) throw ApiError.notFound('Order item');
  const pv = await approvedVersion(item);
  const order = await Order.findById(item.order).select('orderNumber').lean();
  if (!order) throw ApiError.notFound('Order');

  const snapshot = pv.designSnapshot as DesignSnapshot;
  const productType = item.productSnapshot?.slug || snapshot.productName || 'PRODUCT';
  const dir = orderDirectory(order.orderNumber);
  const date = new Date();
  const line = `ITEM${item.lineNumber}`;
  const fname = (output: string, ext: string) => productionFileName({ orderNumber: order.orderNumber, productType, output: `${line}-${output}`, ext, date });

  const csvJobId = item.csvJob ?? pv.csvJob;
  let variables: Record<string, string> | undefined;
  let vdp: Awaited<ReturnType<typeof processCsvJob>> | null = null;
  if (csvJobId) {
    const job = await CSVJob.findById(csvJobId);
    if (!job) throw ApiError.validation('The variable-data job for this item no longer exists');
    if (!job.orderItem) {
      job.order = item.order;
      job.orderItem = item._id;
      await job.save();
    }
    vdp = await processCsvJob(String(job._id));
    const first = await sampleVariables(String(job._id));
    variables = first ?? undefined;
  }

  const warnings: string[] = [];
  const assets = await loadAssets(snapshot, warnings);
  const [pdf, png] = await Promise.all([
    renderPdf(snapshot, { includeBleed: true, cropMarks: true, variables }, assets),
    renderPng(snapshot, { includeBleed: true, dpi: snapshot.dpi, variables }, assets),
  ]);
  const note = (extra: string[] = []) => [...new Set([...extra, ...warnings])].join('\n') || undefined;
  const reference = variables ? ['Reference render of the first CSV row; see the VDP files for the full run.'] : [];

  type Out = { kind: IProductionFile['kind']; fileName: string; buffer: Buffer; contentType: string; extra?: Partial<IProductionFile> };
  const outputs: Out[] = [
    { kind: 'print_pdf', fileName: fname('PRINT', 'pdf'), buffer: pdf.buffer, contentType: 'application/pdf', extra: { pageCount: 1, notes: note([...reference, ...pdf.warnings, 'Crop marks outside the bleed; TrimBox/BleedBox set.']) } },
    { kind: 'print_png', fileName: fname('PRINT', 'png'), buffer: png.buffer, contentType: 'image/png', extra: { dpi: snapshot.dpi, notes: note([...reference, ...png.warnings]) } },
  ];
  const stored: { kind: Out['kind']; fileName: string; key: string; size: number; checksum: string; contentType: string; extra?: Partial<IProductionFile> }[] = [];
  for (const o of outputs) {
    const key = `${dir}/${o.fileName}`;
    await storage().put(BUCKETS.production, key, o.buffer, o.contentType);
    stored.push({ kind: o.kind, fileName: o.fileName, key, size: o.buffer.length, checksum: sha256(o.buffer), contentType: o.contentType, extra: o.extra });
  }
  if (vdp) {
    // Copy VDP outputs into the order directory under production names (csv bucket keeps its own copy).
    for (const [kind, ref, ext, type] of [
      ['vdp_zip', vdp.zip, 'zip', 'application/zip'],
      ['vdp_pdf', vdp.combinedPdf, 'pdf', 'application/pdf'],
    ] as const) {
      const buf = await storage().get(ref.bucket, ref.key);
      const fileName = fname(kind === 'vdp_zip' ? 'VDP' : 'VDP-COMBINED', ext);
      const key = `${dir}/${fileName}`;
      await storage().put(BUCKETS.production, key, buf, type);
      stored.push({ kind, fileName, key, size: buf.length, checksum: sha256(buf), contentType: type, extra: { pageCount: vdp.generated, notes: `${vdp.generated} variable-data records` } });
    }
  }
  // Job ticket: everything the press operator needs, alongside the files.
  const ticket = {
    orderNumber: order.orderNumber,
    lineNumber: item.lineNumber,
    product: item.productSnapshot,
    configuration: item.configuration,
    proof: { versionId: String(pv._id), version: pv.version, checksum: pv.checksum, approvedAt: pv.decidedAt },
    trimMm: { width: snapshot.widthMm, height: snapshot.heightMm },
    bleedMm: snapshot.bleedMm,
    dpi: snapshot.dpi,
    shape: snapshot.shape,
    files: stored.map((s) => ({ kind: s.kind, fileName: s.fileName, sha256: s.checksum, sizeBytes: s.size })),
    warnings: [...new Set([...warnings, ...pdf.warnings])],
    generatedAt: date.toISOString(),
  };
  const ticketBuf = Buffer.from(JSON.stringify(ticket, null, 2));
  const ticketName = fname('JOB-TICKET', 'json');
  await storage().put(BUCKETS.production, `${dir}/${ticketName}`, ticketBuf, 'application/json');
  stored.push({ kind: 'job_ticket', fileName: ticketName, key: `${dir}/${ticketName}`, size: ticketBuf.length, checksum: sha256(ticketBuf), contentType: 'application/json' });

  // Replace older files for this item (remove superseded storage objects with different keys).
  const old = await ProductionFile.find({ orderItem: item._id }).lean();
  const keep = new Set(stored.map((s) => s.key));
  const stale = old.filter((f) => !keep.has(f.storage!.key)).map((f) => f.storage!.key);
  if (stale.length) await storage().remove(BUCKETS.production, stale);
  await ProductionFile.deleteMany({ orderItem: item._id });
  const docs = await ProductionFile.insertMany(
    stored.map((s) => ({
      order: item.order,
      orderItem: item._id,
      proofVersion: pv._id,
      kind: s.kind,
      fileName: s.fileName,
      storage: { bucket: BUCKETS.production, key: s.key },
      contentType: s.contentType,
      sizeBytes: s.size,
      checksum: s.checksum,
      bleedMm: snapshot.bleedMm,
      widthMm: snapshot.widthMm,
      heightMm: snapshot.heightMm,
      dpi: snapshot.dpi,
      generatedBy: actor?.id,
      generatedAt: date,
      ...s.extra,
    })),
  );
  await OrderItem.updateOne({ _id: item._id }, { $set: { productionFilesGeneratedAt: date } });
  await audit({
    actor: actor ?? null,
    action: 'production.files_generated',
    entityType: 'OrderItem',
    entityId: item._id,
    summary: `${docs.length} production files for ${order.orderNumber} line ${item.lineNumber} from proof v${pv.version}`,
    meta: { proofVersion: String(pv._id), files: stored.map((s) => s.fileName) },
  });
  return docs as unknown as IProductionFile[];
}

/* ---------------- Status / queue ---------------- */

export async function productionStatus(orderId: string) {
  const order = await Order.findById(toObjectId(orderId, 'Order')).select('productionReady orderNumber status').lean();
  if (!order) throw ApiError.notFound('Order');
  const items = await OrderItem.find({ order: order._id }).sort({ lineNumber: 1 }).lean();
  const files = await ProductionFile.find({ order: order._id }).sort({ kind: 1 }).lean();
  return {
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    status: order.status,
    productionReady: !!order.productionReady,
    items: await Promise.all(
      items.map(async (it) => {
        const reason = await lockReason(it);
        return {
          orderItemId: String(it._id),
          lineNumber: it.lineNumber,
          productName: it.productSnapshot?.name ?? '',
          proofState: it.proofState,
          locked: !!reason,
          ...(reason ? { reason } : {}),
          files: files.filter((f) => String(f.orderItem) === String(it._id)).map(toProductionFileDto),
        };
      }),
    ),
  };
}

export async function generateForOrder(orderId: string, actor: AuthUser) {
  const order = await Order.findById(toObjectId(orderId, 'Order')).select('_id').lean();
  if (!order) throw ApiError.notFound('Order');
  const items = await OrderItem.find({ order: order._id }).sort({ lineNumber: 1 });
  const results: { orderItemId: string; generated: boolean; files?: number; reason?: string }[] = [];
  for (const it of items) {
    const reason = await lockReason(it);
    if (reason) {
      results.push({ orderItemId: String(it._id), generated: false, reason });
      continue;
    }
    const docs = await generateProductionFiles(String(it._id), actor);
    results.push({ orderItemId: String(it._id), generated: true, files: docs.length });
  }
  if (!results.some((r) => r.generated)) throw ApiError.locked('No item in this order has an approved proof');
  return { results, status: await productionStatus(orderId) };
}

export async function productionQueue() {
  const orders = await Order.find({ status: { $in: ['PROOF', 'PRODUCTION'] }, archivedAt: null })
    .sort({ createdAt: 1 })
    .limit(200)
    .select('orderNumber status productionReady customerDetails.name createdAt paidAt')
    .lean();
  const ids = orders.map((o) => o._id);
  const [items, files] = await Promise.all([
    OrderItem.find({ order: { $in: ids } }).select('order lineNumber productSnapshot.name proofState approvedProofVersion csvJob productionFilesGeneratedAt').sort({ lineNumber: 1 }).lean(),
    ProductionFile.aggregate<{ _id: Types.ObjectId; count: number }>([{ $match: { order: { $in: ids } } }, { $group: { _id: '$orderItem', count: { $sum: 1 } } }]),
  ]);
  const fileCount = new Map(files.map((f) => [String(f._id), f.count]));
  return orders.map((o) => {
    const its = items.filter((i) => String(i.order) === String(o._id));
    const mapped = its.map((i) => ({
      orderItemId: String(i._id),
      lineNumber: i.lineNumber,
      productName: i.productSnapshot?.name ?? '',
      proofState: i.proofState,
      approved: !!i.approvedProofVersion && i.proofState === 'approved',
      variableData: !!i.csvJob,
      filesGenerated: (fileCount.get(String(i._id)) ?? 0) > 0,
      productionFilesGeneratedAt: i.productionFilesGeneratedAt,
    }));
    return {
      orderId: String(o._id),
      orderNumber: o.orderNumber,
      status: o.status,
      customerName: o.customerDetails?.name,
      productionReady: !!o.productionReady,
      itemCount: its.length,
      approvedCount: mapped.filter((m) => m.approved).length,
      filesReady: mapped.length > 0 && mapped.every((m) => m.filesGenerated),
      createdAt: o.createdAt,
      items: mapped,
    };
  });
}

/* ---------------- Download ---------------- */

export async function downloadProductionFile(fileId: string, actor: AuthUser, req?: Request) {
  if (actor.role !== 'admin') throw ApiError.forbidden();
  const file = await ProductionFile.findById(toObjectId(fileId, 'Production file'));
  if (!file) throw ApiError.notFound('Production file');
  const item = await OrderItem.findById(file.orderItem).lean();
  if (!item) throw ApiError.notFound('Order item');
  const reason = await lockReason(item);
  if (reason) throw ApiError.locked(`Download locked: ${reason}`);
  if (String(item.approvedProofVersion) !== String(file.proofVersion)) {
    throw ApiError.locked('This file was generated from a proof version that is no longer the approved one; regenerate the production files');
  }
  file.downloadCount = (file.downloadCount ?? 0) + 1;
  file.lastDownloadedAt = new Date();
  file.lastDownloadedBy = new Types.ObjectId(actor.id);
  await file.save();
  await audit({ actor, action: 'production.file_downloaded', entityType: 'ProductionFile', entityId: file._id, summary: file.fileName, meta: { orderItem: String(item._id), kind: file.kind }, req });
  return { url: await signedUrl(file.storage!, file.fileName), fileName: file.fileName };
}
