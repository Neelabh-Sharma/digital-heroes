/**
 * Artwork uploads: magic-byte validation, SVG safety checks, sha256 checksum, original stored
 * untouched in the private `artwork` bucket, PNG preview for raster/SVG, technical metadata and
 * honest notes for formats we cannot preview on the server (PDF / AI).
 */
import { createHash } from 'crypto';
import path from 'path';
import { Types } from 'mongoose';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import type { AuthUser } from '../middleware/auth';
import { ArtworkFile, type IArtworkFile } from '../models';
import { ApiError } from '../utils/ApiError';
import { toObjectId } from '../utils/ownership';
import { BUCKETS, signedUrl, storage } from './storage.service';
import { sniff, svgSecurityProblems, type SniffedKind } from './render/fileTypes';

const PREVIEW_MAX_PX = 1200;
const MIN_DPI = 150;
const REFERENCE_WIDTH_MM = 100;
const PT_TO_MM = 25.4 / 72;

type Kind = 'png' | 'jpg' | 'svg' | 'pdf' | 'ai';
const EXT_KIND: Record<string, Kind> = { '.png': 'png', '.jpg': 'jpg', '.jpeg': 'jpg', '.svg': 'svg', '.pdf': 'pdf', '.ai': 'ai' };
const MIME: Record<Kind, string> = { png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', pdf: 'application/pdf', ai: 'application/postscript' };
const LABEL: Record<SniffedKind, string> = { png: 'PNG', jpg: 'JPEG', svg: 'SVG', pdf: 'PDF', ps: 'PostScript' };

export interface UploadInput {
  buffer: Buffer;
  originalName: string;
  purpose?: 'design-asset' | 'print-ready';
}

const unsupported = (msg: string) => new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', msg);

/** Decide the stored kind from extension + content; mismatches are rejected. */
export function classify(buffer: Buffer, originalName: string): Kind {
  const ext = path.extname(originalName).toLowerCase();
  const claimed = EXT_KIND[ext];
  if (!claimed) throw unsupported(`Unsupported file type "${ext || 'none'}". Upload PNG, JPG, SVG, PDF or AI files.`);
  const actual = sniff(buffer);
  if (!actual) throw unsupported(`The file content is not a valid ${claimed.toUpperCase()} file`);
  const ok = claimed === 'ai' ? actual === 'pdf' || actual === 'ps' : claimed === actual;
  if (!ok) throw unsupported(`File content (${LABEL[actual]}) does not match its ${ext} extension`);
  return claimed;
}

function lowResWarning(widthPx: number) {
  const dpiAt100 = Math.round(widthPx / (REFERENCE_WIDTH_MM / 25.4));
  return dpiAt100 < MIN_DPI
    ? [`Effective resolution below ${MIN_DPI} DPI at ${REFERENCE_WIDTH_MM}mm wide (${widthPx}px gives ${dpiAt100} DPI). Use it small or upload a larger image.`]
    : [];
}

interface Analysis {
  meta: Record<string, unknown>;
  preview: { supported: boolean; note?: string; png?: Buffer; widthPx?: number; heightPx?: number };
  warnings: string[];
}

async function analyseRaster(buffer: Buffer, kind: 'png' | 'jpg'): Promise<Analysis> {
  let m: sharp.Metadata;
  try {
    m = await sharp(buffer).metadata();
  } catch {
    throw ApiError.validation(`The ${kind.toUpperCase()} file is corrupt or could not be read`);
  }
  // EXIF orientations 5-8 swap width/height
  const swap = (m.orientation ?? 1) >= 5;
  const widthPx = (swap ? m.height : m.width) ?? 0;
  const heightPx = (swap ? m.width : m.height) ?? 0;
  const warnings = lowResWarning(widthPx);
  if (m.space === 'cmyk') warnings.push('CMYK image: on-screen previews are converted to RGB; the original is used for print.');
  const { data, info } = await sharp(buffer).rotate().resize({ width: PREVIEW_MAX_PX, height: PREVIEW_MAX_PX, fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
  return {
    meta: { widthPx, heightPx, dpi: m.density ? Math.round(m.density) : undefined, hasAlpha: !!m.hasAlpha, colorSpace: m.space },
    preview: { supported: true, png: data, widthPx: info.width, heightPx: info.height },
    warnings,
  };
}

async function analyseSvg(buffer: Buffer): Promise<Analysis> {
  const text = buffer.toString('utf8');
  const problems = svgSecurityProblems(text);
  if (problems.length) throw unsupported(`SVG rejected for security reasons: ${problems.join('; ')}`);
  let m: sharp.Metadata;
  try {
    m = await sharp(buffer).metadata();
  } catch {
    throw ApiError.validation('The SVG could not be parsed');
  }
  const w = m.width ?? 0;
  const h = m.height ?? 0;
  const density = Math.min(2400, Math.max(1, (72 * PREVIEW_MAX_PX) / Math.max(w, h, 1)));
  const { data, info } = await sharp(buffer, { density }).resize({ width: PREVIEW_MAX_PX, height: PREVIEW_MAX_PX, fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
  const warnings: string[] = [];
  if (/<\s*text\b/i.test(text)) warnings.push('SVG contains live text: fonts may differ in print. Convert text to outlines for exact output.');
  if (/<\s*image\b/i.test(text)) warnings.push('SVG contains embedded raster images; check their resolution.');
  return { meta: { widthPx: w, heightPx: h, hasAlpha: true }, preview: { supported: true, png: data, widthPx: info.width, heightPx: info.height }, warnings };
}

async function analysePdf(buffer: Buffer, kind: 'pdf' | 'ai'): Promise<Analysis> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    throw ApiError.validation(`The ${kind.toUpperCase()} file could not be parsed as a PDF`);
  }
  const pageCount = doc.getPageCount();
  if (!pageCount) throw ApiError.validation('The PDF has no pages');
  const page = doc.getPage(0);
  const box = page.getTrimBox();
  const pageWidthMm = Math.round(box.width * PT_TO_MM * 10) / 10;
  const pageHeightMm = Math.round(box.height * PT_TO_MM * 10) / 10;
  const warnings: string[] = [];
  if (doc.isEncrypted) warnings.push('PDF is encrypted or password-protected; it may not embed correctly in print files.');
  if (pageCount > 1) warnings.push(`PDF has ${pageCount} pages; only page 1 is used for print.`);
  const label = kind === 'ai' ? 'Illustrator (PDF-compatible) file' : 'PDF';
  return {
    meta: { pageCount, pageWidthMm, pageHeightMm },
    preview: {
      supported: false,
      note: `No raster preview: the server does not rasterise ${label}s. Page 1 is ${pageWidthMm} x ${pageHeightMm} mm (${pageCount} page${pageCount > 1 ? 's' : ''}); it is embedded as vector artwork in the print PDF, so check the proof PDF for the exact appearance.`,
    },
    warnings,
  };
}

function analysePostScript(buffer: Buffer): Analysis {
  const head = buffer.subarray(0, 64 * 1024).toString('latin1');
  const bb = /%%(?:HiRes)?BoundingBox:\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(head);
  const meta: Record<string, unknown> = { pageCount: 1 };
  let size = 'unknown size';
  if (bb) {
    const w = (Number(bb[3]) - Number(bb[1])) * PT_TO_MM;
    const h = (Number(bb[4]) - Number(bb[2])) * PT_TO_MM;
    meta.pageWidthMm = Math.round(w * 10) / 10;
    meta.pageHeightMm = Math.round(h * 10) / 10;
    size = `${meta.pageWidthMm} x ${meta.pageHeightMm} mm`;
  }
  return {
    meta,
    preview: {
      supported: false,
      note: `No preview: this Illustrator file was saved without PDF compatibility (PostScript, ${size}). It cannot be previewed or embedded automatically; our prepress team will process it manually.`,
    },
    warnings: ['PostScript-only AI file: re-save with "Create PDF Compatible File" enabled for automatic proofing.'],
  };
}

export async function toArtworkDto(doc: IArtworkFile | InstanceType<typeof ArtworkFile>) {
  const o = (typeof (doc as { toObject?: unknown }).toObject === 'function' ? (doc as InstanceType<typeof ArtworkFile>).toObject() : doc) as IArtworkFile;
  const preview = o.preview ?? { supported: false };
  const previewUrl = preview.supported && preview.bucket && preview.key ? await signedUrl({ bucket: preview.bucket, key: preview.key }) : undefined;
  return {
    _id: o._id,
    owner: o.owner,
    originalName: o.originalName,
    mimeType: o.mimeType,
    kind: o.kind,
    purpose: o.purpose,
    sizeBytes: o.sizeBytes,
    checksum: o.checksum,
    preview: { supported: !!preview.supported, widthPx: preview.widthPx ?? undefined, heightPx: preview.heightPx ?? undefined, note: preview.note ?? undefined },
    meta: o.meta ?? {},
    warnings: o.warnings ?? [],
    previewUrl,
    createdAt: (o as unknown as { createdAt: Date }).createdAt,
  };
}

export async function createUpload(user: AuthUser, input: UploadInput) {
  if (!input.buffer?.length) throw ApiError.badRequest('A non-empty file is required in field "file"');
  const originalName = path.basename(input.originalName || 'upload').slice(0, 255);
  const kind = classify(input.buffer, originalName);
  const isPs = kind === 'ai' && sniff(input.buffer) === 'ps';
  const analysis =
    kind === 'png' || kind === 'jpg'
      ? await analyseRaster(input.buffer, kind)
      : kind === 'svg'
        ? await analyseSvg(input.buffer)
        : isPs
          ? analysePostScript(input.buffer)
          : await analysePdf(input.buffer, kind);

  const id = new Types.ObjectId();
  const base = `users/${user.id}/${id}`;
  const ext = kind === 'jpg' ? 'jpg' : kind;
  const key = `${base}/original.${ext}`;
  await storage().put(BUCKETS.artwork, key, input.buffer, MIME[kind]);
  let previewRef: { bucket?: string; key?: string } = {};
  if (analysis.preview.png) {
    const pkey = `${base}/preview.png`;
    await storage().put(BUCKETS.artwork, pkey, analysis.preview.png, 'image/png');
    previewRef = { bucket: BUCKETS.artwork, key: pkey };
  }
  const doc = await ArtworkFile.create({
    _id: id,
    owner: user.id,
    originalName,
    mimeType: MIME[kind],
    kind,
    purpose: input.purpose ?? 'design-asset',
    sizeBytes: input.buffer.length,
    checksum: createHash('sha256').update(input.buffer).digest('hex'),
    storage: { bucket: BUCKETS.artwork, key },
    preview: { supported: analysis.preview.supported, ...previewRef, widthPx: analysis.preview.widthPx, heightPx: analysis.preview.heightPx, note: analysis.preview.note },
    meta: analysis.meta,
    warnings: analysis.warnings,
  });
  return toArtworkDto(doc);
}

/** Owner-only access (404 for anything else, including other customers' files). */
async function ownFile(user: AuthUser, id: string, { allowAdmin = false } = {}) {
  const doc = await ArtworkFile.findOne({ _id: toObjectId(id, 'Upload'), deletedAt: null, kind: { $ne: 'csv' } });
  if (!doc) throw ApiError.notFound('Upload');
  if (String(doc.owner) !== user.id && !(allowAdmin && user.role === 'admin')) throw ApiError.notFound('Upload');
  return doc;
}

export async function listUploads(user: AuthUser, q: { skip: number; limit: number; purpose?: string; kind?: string }) {
  const filter: Record<string, unknown> = { owner: new Types.ObjectId(user.id), deletedAt: null, kind: { $ne: 'csv' } };
  if (q.purpose) filter.purpose = q.purpose;
  if (q.kind) filter.kind = q.kind;
  const [rows, total] = await Promise.all([ArtworkFile.find(filter).sort({ createdAt: -1 }).skip(q.skip).limit(q.limit), ArtworkFile.countDocuments(filter)]);
  return { rows: await Promise.all(rows.map(toArtworkDto)), total };
}

export async function getUpload(user: AuthUser, id: string) {
  return toArtworkDto(await ownFile(user, id, { allowAdmin: true }));
}

/** Soft delete: binaries stay because orders / proofs may reference them. */
export async function deleteUpload(user: AuthUser, id: string) {
  const doc = await ownFile(user, id);
  doc.deletedAt = new Date();
  await doc.save();
  return { _id: doc._id, deleted: true };
}
