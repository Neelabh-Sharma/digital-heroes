/**
 * CSV variable-data service: upload + parse, mapping, row validation, watermarked previews,
 * admin processing (per-row PDFs + combined PDF + report in a ZIP) and order linkage.
 * Customers only ever see their own jobs (404 otherwise); processing/downloads are admin-only and
 * require the linked order item to have an APPROVED proof - outputs are rendered from that
 * proof version's immutable snapshot, never from the editable design.
 */
import { createHash } from 'crypto';
import path from 'path';
import { PassThrough } from 'stream';
import archiver from 'archiver';
import { Types } from 'mongoose';
import type { AuthUser } from '../middleware/auth';
import { ArtworkFile, CSVJob, CSVJobRow, Design, Order, OrderItem, Product, ProofVersion, type ICSVJob } from '../models';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';
import { productionFileName } from '../utils/naming';
import { assertOwnerOrAdmin, toObjectId } from '../utils/ownership';
import { enqueue } from '../jobs';
import { registerCsvWorker as ensureCsvWorker } from '../jobs/csvWorker';
import { audit } from './audit.service';
import { previewSnapshot } from './design.service';
import { BUCKETS, signedUrl, storage } from './storage.service';
import { loadAssets, PdfComposer, renderPdf, renderProofPreview, type DesignSnapshot } from './render';
import { csvCell, parseCsv, suggestMapping, validateRows, variablesFor } from './render/vdp';

export const CSV_JOB_NAME = 'csv.process';
const MAX_PREVIEWS = 3;

type JobDoc = InstanceType<typeof CSVJob>;

/* ---------------- DTOs ---------------- */

export function toCsvJobDto(job: JobDoc | ICSVJob) {
  const o = (typeof (job as JobDoc).toObject === 'function' ? (job as JobDoc).toObject() : job) as ICSVJob & { createdAt?: Date; updatedAt?: Date };
  return {
    _id: o._id,
    owner: o.owner,
    status: o.status,
    originalName: o.originalName ?? '',
    columns: o.columns ?? [],
    placeholders: o.placeholders ?? [],
    mapping: (o.mapping ?? {}) as Record<string, string>,
    suggestedMapping: suggestMapping(o.placeholders ?? [], o.columns ?? []),
    uniqueColumn: o.uniqueColumn ?? undefined,
    requiredPlaceholders: o.requiredPlaceholders ?? [],
    stats: o.stats,
    progress: o.progress ?? 0,
    design: o.design ?? undefined,
    product: o.product ?? undefined,
    order: o.order ?? undefined,
    orderItem: o.orderItem ?? undefined,
    error: o.error ?? undefined,
    hasZip: !!o.outputs?.zip?.key,
    queuedAt: o.queuedAt ?? undefined,
    startedAt: o.startedAt ?? undefined,
    finishedAt: o.finishedAt ?? undefined,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

/* ---------------- Access ---------------- */

export async function getJobForUser(user: AuthUser, id: string) {
  const job = await CSVJob.findById(toObjectId(id, 'CSV job'));
  if (!job) throw ApiError.notFound('CSV job');
  assertOwnerOrAdmin(user, job.owner, 'CSV job');
  return job;
}

/* ---------------- Create / mapping / validation ---------------- */

export async function createCsvJob(user: AuthUser, file: { buffer: Buffer; originalName: string }, designId: string) {
  const design = await Design.findById(toObjectId(designId, 'Design'));
  if (!design || design.isArchived) throw ApiError.notFound('Design');
  assertOwnerOrAdmin(user, design.owner, 'Design');
  if (!design.placeholders?.length) {
    throw ApiError.validation('This design has no {{placeholders}} - add text such as {{name}} before uploading variable data');
  }
  if (!file.buffer?.length) throw ApiError.badRequest('A non-empty CSV is required in field "file"');
  if (file.buffer.includes(0)) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'The file is not a text CSV');
  const { columns, rows } = parseCsv(file.buffer);

  const owner = String(design.owner);
  const jobId = new Types.ObjectId();
  const originalName = path.basename(file.originalName || 'data.csv').slice(0, 255);
  const key = `users/${owner}/${jobId}/source.csv`;
  await storage().put(BUCKETS.csv, key, file.buffer, 'text/csv');
  const source = await ArtworkFile.create({
    owner,
    originalName,
    mimeType: 'text/csv',
    kind: 'csv',
    purpose: 'csv',
    sizeBytes: file.buffer.length,
    checksum: createHash('sha256').update(file.buffer).digest('hex'),
    storage: { bucket: BUCKETS.csv, key },
    preview: { supported: false, note: 'CSV data file' },
    meta: { pageCount: rows.length },
  });
  const job = await CSVJob.create({
    _id: jobId,
    owner,
    design: design._id,
    template: design.template,
    product: design.product,
    sourceFile: source._id,
    originalName,
    status: 'uploaded',
    columns,
    placeholders: design.placeholders,
    mapping: {},
    requiredPlaceholders: design.placeholders,
    stats: { total: rows.length, valid: 0, invalid: 0, duplicates: 0, missing: 0, overflow: 0, generated: 0 },
  });
  await CSVJobRow.insertMany(rows.map((data, i) => ({ job: job._id, rowIndex: i + 1, data, status: 'pending' })));
  return toCsvJobDto(job);
}

export async function listRows(user: AuthUser, id: string, q: { status?: string; skip: number; limit: number }) {
  const job = await getJobForUser(user, id);
  const filter: Record<string, unknown> = { job: job._id, ...(q.status ? { status: q.status } : {}) };
  const [rows, total] = await Promise.all([
    CSVJobRow.find(filter).sort({ rowIndex: 1 }).skip(q.skip).limit(q.limit).select('-output.key').lean(),
    CSVJobRow.countDocuments(filter),
  ]);
  return { rows, total };
}

async function designContext(job: JobDoc) {
  const design = await Design.findById(job.design);
  if (!design) throw ApiError.validation('The design linked to this CSV job no longer exists');
  const product = await Product.findById(design.product).select('print').lean();
  return { design, limits: { minFontSizePt: product?.print?.minFontSizePt ?? undefined, maxFontSizePt: product?.print?.maxFontSizePt ?? undefined } };
}

/** Run validation for every row of a job with its current mapping and store results + stats. */
export async function revalidateJob(job: JobDoc, elements?: unknown[]) {
  const { design, limits } = await designContext(job);
  const els = (elements ?? design.toObject().elements) as { type: string }[];
  const rows = await CSVJobRow.find({ job: job._id }).sort({ rowIndex: 1 }).select('rowIndex data').lean();
  const results = validateRows(
    rows.map((r) => ({ rowIndex: r.rowIndex, data: r.data as Record<string, string> })),
    {
      textElements: els.filter((e) => e.type === 'text') as never,
      mapping: (job.mapping ?? {}) as Record<string, string>,
      required: job.requiredPlaceholders ?? [],
      uniqueColumn: job.uniqueColumn ?? undefined,
      limits,
    },
  );
  const byIndex = new Map(rows.map((r) => [r.rowIndex, r._id]));
  const ops = results.map((r) => ({
    updateOne: { filter: { _id: byIndex.get(r.rowIndex) }, update: { $set: { status: r.status, issues: r.issues, warnings: r.warnings, fit: r.fit }, $unset: { output: 1 } } },
  }));
  for (let i = 0; i < ops.length; i += 1000) await CSVJobRow.bulkWrite(ops.slice(i, i + 1000) as never, { ordered: false });
  const has = (r: (typeof results)[number], code: string) => r.issues.some((x) => x.code === code);
  job.stats = {
    total: results.length,
    valid: results.filter((r) => r.status === 'valid').length,
    invalid: results.filter((r) => r.status === 'invalid').length,
    duplicates: results.filter((r) => has(r, 'DUPLICATE')).length,
    missing: results.filter((r) => has(r, 'MISSING_VALUE')).length,
    overflow: results.filter((r) => has(r, 'TEXT_OVERFLOW')).length,
    generated: 0,
  };
  job.status = 'validated';
  job.progress = 0;
  job.error = undefined;
  await job.save();
  return job;
}

export async function updateMapping(user: AuthUser, id: string, input: { mapping: Record<string, string>; uniqueColumn?: string | null; requiredPlaceholders?: string[] }) {
  const job = await getJobForUser(user, id);
  if (job.status === 'queued' || job.status === 'processing') throw ApiError.conflict('The job is being processed; mapping cannot change now');
  if (job.order && job.status === 'completed') throw ApiError.conflict('This job has already been produced for an order');
  const errs: { path: string; message: string }[] = [];
  const mapping: Record<string, string> = {};
  for (const [ph, col] of Object.entries(input.mapping ?? {})) {
    if (!job.placeholders.includes(ph)) errs.push({ path: `mapping.${ph}`, message: `Unknown placeholder {{${ph}}}` });
    else if (!col) continue;
    else if (!job.columns.includes(col)) errs.push({ path: `mapping.${ph}`, message: `Unknown column "${col}"` });
    else mapping[ph] = col;
  }
  const required = input.requiredPlaceholders ?? job.placeholders;
  for (const ph of required) {
    if (!job.placeholders.includes(ph)) errs.push({ path: 'requiredPlaceholders', message: `Unknown placeholder {{${ph}}}` });
    else if (!mapping[ph]) errs.push({ path: `mapping.${ph}`, message: `Required placeholder {{${ph}}} is not mapped to a column` });
  }
  if (input.uniqueColumn && !job.columns.includes(input.uniqueColumn)) errs.push({ path: 'uniqueColumn', message: `Unknown column "${input.uniqueColumn}"` });
  if (errs.length) throw ApiError.validation('Invalid CSV mapping', errs);
  job.mapping = mapping;
  job.uniqueColumn = input.uniqueColumn || undefined;
  job.requiredPlaceholders = required;
  job.markModified('mapping');
  return toCsvJobDto(await revalidateJob(job));
}

/* ---------------- Previews ---------------- */

export async function previewRows(user: AuthUser, id: string, rowIndexes?: number[]) {
  const job = await getJobForUser(user, id);
  if (job.status === 'uploaded') throw ApiError.validation('Map the CSV columns before previewing');
  const filter = rowIndexes?.length
    ? { job: job._id, rowIndex: { $in: rowIndexes.slice(0, MAX_PREVIEWS) } }
    : { job: job._id, status: { $in: ['valid', 'generated'] } };
  const rows = await CSVJobRow.find(filter).sort({ rowIndex: 1 }).limit(MAX_PREVIEWS).lean();
  if (!rows.length) throw ApiError.validation('No rows available to preview');
  const { design } = await designContext(job);
  const snap = await previewSnapshot(design);
  const assets = await loadAssets(snap, []);
  const previews = [];
  for (const row of rows) {
    const r = await renderProofPreview(snap, { variables: variablesFor(row.data as Record<string, string>, job.mapping as Record<string, string>), watermark: 'PROOF' }, assets);
    const key = `users/${job.owner}/${job._id}/previews/row-${row.rowIndex}-${Date.now()}.png`;
    await storage().put(BUCKETS.csv, key, r.buffer, 'image/png');
    previews.push({ rowIndex: row.rowIndex, url: await signedUrl({ bucket: BUCKETS.csv, key }), fits: r.fits, warnings: r.warnings });
  }
  return { previews };
}

/* ---------------- Order linkage (used by orders / proofs) ---------------- */

/** Variables of the first valid row (used to render a representative proof), or null. */
export async function sampleVariables(csvJobId: string): Promise<Record<string, string> | null> {
  if (!Types.ObjectId.isValid(csvJobId)) return null;
  const job = await CSVJob.findById(csvJobId).select('mapping').lean();
  if (!job) return null;
  const row = await CSVJobRow.findOne({ job: job._id, status: { $in: ['valid', 'generated'] } }).sort({ rowIndex: 1 }).lean();
  return row ? variablesFor(row.data as Record<string, string>, (job.mapping ?? {}) as Record<string, string>) : null;
}

/**
 * Links a validated CSV job (owned by `user`) to an order item. Throws 404 for foreign jobs and
 * 422 when the job has no valid rows or is not validated.
 */
export async function attachCsvJobToOrderItem(csvJobId: string, orderId: string, orderItemId: string, user: AuthUser): Promise<void> {
  const job = await CSVJob.findById(toObjectId(csvJobId, 'CSV job'));
  if (!job) throw ApiError.notFound('CSV job');
  assertOwnerOrAdmin(user, job.owner, 'CSV job');
  if (job.status !== 'validated') throw ApiError.validation('The CSV job must be mapped and validated before ordering');
  if (!job.stats?.valid) throw ApiError.validation('The CSV job has no valid rows');
  if (job.orderItem && String(job.orderItem) !== String(orderItemId)) throw ApiError.conflict('This CSV job is already attached to another order item');
  job.order = new Types.ObjectId(String(orderId));
  job.orderItem = new Types.ObjectId(String(orderItemId));
  await job.save();
}

/** Clone a CSV job for a reorder (same data & mapping, new job id, owned by the same customer). */
export async function cloneCsvJob(csvJobId: string): Promise<string> {
  const src = await CSVJob.findById(toObjectId(csvJobId, 'CSV job')).lean();
  if (!src) throw ApiError.notFound('CSV job');
  const id = new Types.ObjectId();
  await CSVJob.create({
    _id: id,
    owner: src.owner,
    design: src.design,
    template: src.template,
    product: src.product,
    sourceFile: src.sourceFile,
    originalName: src.originalName,
    status: src.status === 'uploaded' ? 'uploaded' : 'validated',
    columns: src.columns,
    placeholders: src.placeholders,
    mapping: src.mapping,
    uniqueColumn: src.uniqueColumn,
    requiredPlaceholders: src.requiredPlaceholders,
    stats: { ...src.stats, generated: 0 },
    clonedFrom: src._id,
  });
  const rows = await CSVJobRow.find({ job: src._id }).sort({ rowIndex: 1 }).lean();
  const docs = rows.map((r) => ({
    job: id,
    rowIndex: r.rowIndex,
    data: r.data,
    status: r.status === 'generated' || r.status === 'failed' ? 'valid' : r.status,
    issues: (r.issues ?? []).filter((i) => i.code !== 'RENDER_FAILED'),
    warnings: r.warnings,
    fit: r.fit,
  }));
  for (let i = 0; i < docs.length; i += 1000) await CSVJobRow.insertMany(docs.slice(i, i + 1000));
  return String(id);
}

/* ---------------- Processing (admin) ---------------- */

/** Approved proof version for the job's order item, or a 423 explaining why it is locked. */
async function approvedVersionFor(job: JobDoc) {
  if (!job.orderItem) throw ApiError.locked('This CSV job is not linked to an order item yet');
  const item = await OrderItem.findById(job.orderItem).lean();
  if (!item) throw ApiError.locked('The linked order item no longer exists');
  if (!item.approvedProofVersion) throw ApiError.locked('Variable-data output is locked until the customer approves the proof');
  const pv = await ProofVersion.findById(item.approvedProofVersion).lean();
  if (!pv || pv.status !== 'approved' || String(pv.orderItem) !== String(item._id)) throw ApiError.locked('The approved proof version could not be verified');
  if (!pv.designSnapshot) throw ApiError.locked('The approved proof has no design snapshot');
  return { item, pv };
}

export async function requestProcessing(actor: AuthUser, id: string) {
  const job = await getJobForUser(actor, id);
  if (job.status === 'queued' || job.status === 'processing') return toCsvJobDto(job);
  if (job.status === 'uploaded') throw ApiError.validation('The CSV job has not been mapped/validated');
  await approvedVersionFor(job);
  if (!job.stats?.valid) throw ApiError.validation('The CSV job has no valid rows to generate');
  job.status = 'queued';
  job.queuedAt = new Date();
  job.progress = 0;
  job.error = undefined;
  await job.save();
  await audit({ actor, action: 'csv.process_requested', entityType: 'CSVJob', entityId: job._id, summary: `VDP generation queued (${job.stats.valid} rows)` });
  ensureCsvWorker();
  try {
    enqueue(CSV_JOB_NAME, { jobId: String(job._id) });
  } catch {
    // Registration can be lost to an import cycle under some loaders; register again and retry once.
    ensureCsvWorker(true);
    enqueue(CSV_JOB_NAME, { jobId: String(job._id) });
  }
  return toCsvJobDto(job);
}

function zipBuffer(entries: { name: string; data: Buffer }[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const archive = archiver('zip', { zlib: { level: 6 } });
    const sink = new PassThrough();
    const chunks: Buffer[] = [];
    sink.on('data', (c: Buffer) => chunks.push(c));
    sink.on('end', () => resolve(Buffer.concat(chunks)));
    archive.on('error', reject);
    archive.on('warning', (err) => logger.warn({ err }, 'archiver warning'));
    archive.pipe(sink);
    for (const e of entries) archive.append(e.data, { name: e.name });
    void archive.finalize();
  });
}

export interface CsvOutputs {
  zip: { bucket: string; key: string; sizeBytes: number; fileName: string };
  combinedPdf: { bucket: string; key: string; fileName: string; sizeBytes: number; pageCount: number };
  report: { bucket: string; key: string; fileName: string };
  generated: number;
  proofVersion: string;
}

/**
 * Render every valid row from the APPROVED proof snapshot: one PDF per row (bleed, TrimBox) + a
 * combined multi-page PDF + report.csv, zipped. Updates job status/progress/stats and rows.
 */
export async function processCsvJob(jobId: string): Promise<CsvOutputs> {
  const job = await CSVJob.findById(jobId);
  if (!job) throw ApiError.notFound('CSV job');
  try {
    const { item, pv } = await approvedVersionFor(job);
    const order = await Order.findById(job.order ?? item.order).select('orderNumber').lean();
    if (!order) throw ApiError.locked('The linked order no longer exists');
    job.status = 'processing';
    job.startedAt = new Date();
    job.progress = 0;
    job.error = undefined;
    await job.save();

    const snapshot = pv.designSnapshot as DesignSnapshot;
    const mapping = (job.mapping ?? {}) as Record<string, string>;
    const productType = item.productSnapshot?.slug || snapshot.productName || 'PRODUCT';
    const now = new Date();
    const name = (output: string, ext: string) => productionFileName({ orderNumber: order.orderNumber, productType, output, ext, date: now });
    const warnings: string[] = [];
    const assets = await loadAssets(snapshot, warnings);
    const combined = await PdfComposer.create(`${order.orderNumber} variable data`);

    const rows = await CSVJobRow.find({ job: job._id }).sort({ rowIndex: 1 }).lean();
    const valid = rows.filter((r) => r.status === 'valid' || r.status === 'generated' || r.status === 'failed');
    const entries: { name: string; data: Buffer }[] = [];
    const rowUpdates: { id: unknown; set: Record<string, unknown> }[] = [];
    const report: string[] = [['row', 'status', 'file', 'issues', ...job.columns].map(csvCell).join(',')];
    const step = Math.max(1, Math.floor(valid.length / 20));
    let generated = 0;
    let done = 0;
    for (const row of rows) {
      const data = row.data as Record<string, string>;
      const isCandidate = valid.includes(row);
      if (!isCandidate) {
        report.push([row.rowIndex, 'skipped', '', (row.issues ?? []).map((i) => `${i.code}: ${i.message}`).join(' | '), ...job.columns.map((c) => data[c])].map(csvCell).join(','));
        continue;
      }
      const vars = variablesFor(data, mapping);
      const label = (job.uniqueColumn ? data[job.uniqueColumn] : Object.values(vars).find((v) => v.trim())) ?? '';
      const fileName = name(`ROW-${String(row.rowIndex).padStart(4, '0')}${label ? `-${label.slice(0, 30)}` : ''}`, 'pdf');
      try {
        const r = await renderPdf(snapshot, { variables: vars, includeBleed: true }, assets);
        await combined.addPage(snapshot, assets, { variables: vars, includeBleed: true });
        entries.push({ name: `rows/${fileName}`, data: r.buffer });
        const overflow = r.fits.some((f) => f.overflow);
        rowUpdates.push({ id: row._id, set: { status: 'generated', output: { fileName }, warnings: [...(row.warnings ?? []), ...r.warnings].slice(0, 20) } });
        report.push([row.rowIndex, overflow ? 'generated (overflow)' : 'generated', fileName, '', ...job.columns.map((c) => data[c])].map(csvCell).join(','));
        generated++;
      } catch (err) {
        const msg = (err as Error).message;
        rowUpdates.push({ id: row._id, set: { status: 'failed', issues: [...(row.issues ?? []), { code: 'RENDER_FAILED', message: msg }] } });
        report.push([row.rowIndex, 'failed', '', `RENDER_FAILED: ${msg}`, ...job.columns.map((c) => data[c])].map(csvCell).join(','));
      }
      done++;
      if (done % step === 0) await CSVJob.updateOne({ _id: job._id }, { $set: { progress: Math.min(95, Math.round((done / valid.length) * 95)) } });
    }
    if (!generated) throw new Error('No rows could be generated');

    const combinedName = name('VDP-COMBINED', 'pdf');
    const reportName = name('VDP-REPORT', 'csv');
    const zipName = name('VDP-ZIP', 'zip');
    const combinedPdf = Buffer.from(await combined.save());
    const reportCsv = Buffer.from(`﻿${report.join('\r\n')}\r\n`, 'utf8');
    entries.push({ name: combinedName, data: combinedPdf }, { name: 'report.csv', data: reportCsv });
    const zip = await zipBuffer(entries);

    const base = `jobs/${job._id}/output`;
    const put = (fileName: string, buf: Buffer, type: string) => storage().put(BUCKETS.csv, `${base}/${fileName}`, buf, type);
    const [z, c, rep] = await Promise.all([put(zipName, zip, 'application/zip'), put(combinedName, combinedPdf, 'application/pdf'), put(reportName, reportCsv, 'text/csv')]);

    for (let i = 0; i < rowUpdates.length; i += 1000) {
      await CSVJobRow.bulkWrite(rowUpdates.slice(i, i + 1000).map((u) => ({ updateOne: { filter: { _id: u.id }, update: { $set: u.set } } })), { ordered: false });
    }
    job.outputs = { zip: { bucket: z.bucket, key: z.key, sizeBytes: z.sizeBytes }, combinedPdf: { bucket: c.bucket, key: c.key }, report: { bucket: rep.bucket, key: rep.key } };
    job.stats!.generated = generated;
    job.status = 'completed';
    job.progress = 100;
    job.finishedAt = new Date();
    job.proofVersion = pv._id;
    await job.save();
    return {
      zip: { bucket: z.bucket, key: z.key, sizeBytes: z.sizeBytes, fileName: zipName },
      combinedPdf: { bucket: c.bucket, key: c.key, fileName: combinedName, sizeBytes: c.sizeBytes, pageCount: generated },
      report: { bucket: rep.bucket, key: rep.key, fileName: reportName },
      generated,
      proofVersion: String(pv._id),
    };
  } catch (err) {
    await CSVJob.updateOne({ _id: job._id }, { $set: { status: 'failed', error: (err as Error).message, finishedAt: new Date() } });
    throw err;
  }
}

export async function downloadZip(actor: AuthUser, id: string, req?: import('express').Request) {
  const job = await getJobForUser(actor, id);
  if (job.status !== 'completed' || !job.outputs?.zip?.key) throw ApiError.conflict('The ZIP is not ready yet');
  await approvedVersionFor(job);
  const fileName = path.basename(job.outputs.zip.key);
  await audit({ actor, action: 'csv.zip_downloaded', entityType: 'CSVJob', entityId: job._id, summary: fileName, req });
  return { url: await signedUrl({ bucket: job.outputs.zip.bucket, key: job.outputs.zip.key }, fileName), fileName };
}

