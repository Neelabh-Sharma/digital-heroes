/**
 * Designs: customer-owned, mutable layouts (version++ on each save) validated against the product's
 * print-area rules. Orders/proofs never reference a Design directly - they take an immutable
 * DesignSnapshot (snapshotFromDesign / snapshotFromUploads).
 */
import { Types } from 'mongoose';
import type { AuthUser } from '../middleware/auth';
import { ArtworkFile, Design, Product, ProductTemplate, type IDesign } from '../models';
import { ApiError } from '../utils/ApiError';
import { assertOwnerOrAdmin, scopeToOwner, toObjectId } from '../utils/ownership';
import { logger } from '../utils/logger';
import { BUCKETS, signedUrl, storage } from './storage.service';
import { extractPlaceholders, renderPdf, renderPng, renderProofPreview, renderSvg } from './render';
import { validatePrintArea } from './render/printArea';
import type { DesignSnapshot, ElementSnapshot } from './render/types';
import type { CreateDesignInput, UpdateDesignInput } from '../validators/design.validators';

const SIZE_TOLERANCE_MM = 0.5;
const THUMB_LONG_EDGE_PX = 480;

type ProductDoc = NonNullable<Awaited<ReturnType<typeof loadProduct>>>;

async function loadProduct(productId: unknown) {
  if (!Types.ObjectId.isValid(String(productId))) return null;
  return Product.findById(productId).populate<{ category: { slug: string; name: string } | null }>('category', 'slug name').lean();
}

async function requireProduct(productId: unknown) {
  const p = await loadProduct(productId);
  if (!p) throw ApiError.notFound('Product');
  return p;
}

function printRules(p: ProductDoc) {
  return {
    bleedMm: p.print?.bleedMm ?? 2,
    safeMm: p.print?.safeMm ?? 3,
    dpi: p.print?.dpi ?? 300,
    shape: (p.print?.shape ?? 'rect') as DesignSnapshot['shape'],
    cornerRadiusMm: p.print?.cornerRadiusMm ?? 0,
    allowedFonts: p.print?.allowedFonts ?? [],
    minFontSizePt: p.print?.minFontSizePt ?? 6,
    maxFontSizePt: p.print?.maxFontSizePt ?? 200,
  };
}

/** Distinct placeholders across all text elements. */
export function placeholdersOf(elements: { type: string; text?: string | null }[]) {
  const out: string[] = [];
  for (const el of elements) if (el.type === 'text') for (const p of extractPlaceholders(el.text)) if (!out.includes(p)) out.push(p);
  return out;
}

function assertSizeAllowed(p: ProductDoc, widthMm: number, heightMm: number) {
  const d = p.dimensions;
  if (!d) return;
  const errs: { path: string; message: string }[] = [];
  if (widthMm < d.minWidthMm - SIZE_TOLERANCE_MM || widthMm > d.maxWidthMm + SIZE_TOLERANCE_MM) errs.push({ path: 'widthMm', message: `Width must be between ${d.minWidthMm} and ${d.maxWidthMm} mm` });
  if (heightMm < d.minHeightMm - SIZE_TOLERANCE_MM || heightMm > d.maxHeightMm + SIZE_TOLERANCE_MM) errs.push({ path: 'heightMm', message: `Height must be between ${d.minHeightMm} and ${d.maxHeightMm} mm` });
  if (errs.length) throw ApiError.validation('Design size is outside the product limits', errs);
}

/** Load the artwork files referenced by image elements; all must belong to `ownerId` and be live. */
async function artworkChecksums(elements: { type: string; artworkFile?: unknown }[], ownerId: string) {
  const ids = [...new Set(elements.filter((e) => e.type === 'image' && e.artworkFile).map((e) => String(e.artworkFile)))];
  if (!ids.length) return { checksums: {} as Record<string, string>, missing: [] as string[] };
  const docs = await ArtworkFile.find({ _id: { $in: ids.filter((i) => Types.ObjectId.isValid(i)) }, owner: ownerId, deletedAt: null, kind: { $ne: 'csv' } })
    .select('checksum')
    .lean();
  const checksums: Record<string, string> = {};
  for (const d of docs) checksums[String(d._id)] = d.checksum;
  return { checksums, missing: ids.filter((i) => !checksums[i]) };
}

/**
 * Full validation of a design body against its product. Throws 422 DESIGN_OUT_OF_BOUNDS with
 * per-element details; returns soft warnings (overflow, missing glyphs) otherwise.
 */
export async function validateDesign(
  d: { widthMm: number; heightMm: number; elements: { id: string; type: string; artworkFile?: unknown; [k: string]: unknown }[] },
  product: ProductDoc,
  ownerId: string,
) {
  assertSizeAllowed(product, d.widthMm, d.heightMm);
  const rules = printRules(product);
  const { issues, warnings } = validatePrintArea(d as never, rules);
  const { checksums, missing } = await artworkChecksums(d.elements, ownerId);
  d.elements.forEach((el, i) => {
    if (el.type === 'image' && el.artworkFile && missing.includes(String(el.artworkFile))) {
      issues.push({ path: `elements.${i}`, elementId: el.id, code: 'ARTWORK_NOT_FOUND', message: `Image ${el.id} references an artwork file that does not exist in your uploads` });
    }
  });
  if (issues.length) {
    throw new ApiError(422, 'DESIGN_OUT_OF_BOUNDS', `${issues.length} element(s) break the print-area rules for ${product.name}`, issues);
  }
  return { warnings, checksums };
}

/* ---------------- DTO ---------------- */

export async function toDesignDto(doc: IDesign | (Record<string, unknown> & { thumbnail?: { bucket?: string | null; key?: string | null } | null }), warnings?: string[]) {
  const o = (typeof (doc as { toObject?: unknown }).toObject === 'function' ? (doc as unknown as { toObject: () => Record<string, unknown> }).toObject() : { ...doc }) as Record<string, unknown> & {
    thumbnail?: { bucket?: string | null; key?: string | null } | null;
  };
  let thumbnailUrl: string | undefined;
  if (o.thumbnail?.bucket && o.thumbnail?.key) thumbnailUrl = await signedUrl(o.thumbnail).catch(() => undefined);
  delete o.thumbnail;
  delete o.__v;
  return { ...o, thumbnailUrl, ...(warnings ? { warnings } : {}) };
}

/* ---------------- CRUD ---------------- */

export async function getDesignForUser(user: AuthUser, id: string, { write = false } = {}) {
  const d = await Design.findById(toObjectId(id, 'Design'));
  if (!d) throw ApiError.notFound('Design');
  // Admins may read any design; only the owner may modify it.
  if (write) {
    if (String(d.owner) !== user.id) throw ApiError.notFound('Design');
  } else assertOwnerOrAdmin(user, d.owner, 'Design');
  return d;
}

export async function listDesigns(user: AuthUser, q: { page: number; limit: number; skip: number; product?: string }) {
  const filter = scopeToOwner(user, { isArchived: false, ...(q.product ? { product: new Types.ObjectId(q.product) } : {}) } as Record<string, unknown>);
  const [rows, total] = await Promise.all([Design.find(filter).sort({ updatedAt: -1 }).skip(q.skip).limit(q.limit), Design.countDocuments(filter)]);
  return { rows: await Promise.all(rows.map((r) => toDesignDto(r))), total };
}

async function storeThumbnail(design: InstanceType<typeof Design>, product: ProductDoc) {
  try {
    const snap = buildSnapshot(design, product, {});
    const longMm = Math.max(snap.widthMm, snap.heightMm) + 2 * snap.bleedMm;
    const png = await renderPng(snap, { includeBleed: false, dpi: (THUMB_LONG_EDGE_PX / longMm) * 25.4 });
    const key = `users/${design.owner}/${design._id}/thumbnail.png`;
    await storage().put(BUCKETS.designs, key, png.buffer, 'image/png');
    design.thumbnail = { bucket: BUCKETS.designs, key };
    await Design.updateOne({ _id: design._id }, { $set: { thumbnail: design.thumbnail } });
  } catch (err) {
    logger.warn({ err, design: String(design._id) }, 'Design thumbnail render failed');
  }
}

export async function createDesign(user: AuthUser, input: CreateDesignInput) {
  const product = await requireProduct(input.productId);
  if (!product.isActive) throw ApiError.notFound('Product');
  if (product.supportsDesigner === false) throw ApiError.validation('This product does not support the online designer');
  if (input.templateId) {
    const t = await ProductTemplate.findById(input.templateId).select('product').lean();
    if (!t || String(t.product) !== String(product._id)) throw ApiError.validation('Template does not belong to this product', [{ path: 'templateId', message: 'Invalid template' }]);
  }
  const { warnings } = await validateDesign(input, product, user.id);
  const rules = printRules(product);
  const design = await Design.create({
    owner: user.id,
    product: product._id,
    template: input.templateId,
    name: input.name,
    widthMm: input.widthMm,
    heightMm: input.heightMm,
    bleedMm: rules.bleedMm,
    safeMm: rules.safeMm,
    background: input.background,
    elements: input.elements,
    placeholders: placeholdersOf(input.elements),
    configuration: input.configuration,
    version: 1,
  });
  await storeThumbnail(design, product);
  return toDesignDto(design, warnings);
}

export async function updateDesign(user: AuthUser, id: string, input: UpdateDesignInput) {
  const design = await getDesignForUser(user, id, { write: true });
  if (design.isArchived) throw ApiError.conflict('Archived designs cannot be edited');
  if (input.version !== undefined && input.version !== design.version) {
    throw ApiError.conflict(`Design was saved elsewhere (server version ${design.version}); reload before saving`);
  }
  const product = await requireProduct(design.product);
  const next = {
    widthMm: input.widthMm ?? design.widthMm,
    heightMm: input.heightMm ?? design.heightMm,
    elements: (input.elements ?? design.toObject().elements) as { id: string; type: string; [k: string]: unknown }[],
  };
  const { warnings } = await validateDesign(next, product, String(design.owner));
  const rules = printRules(product);
  if (input.name !== undefined) design.name = input.name;
  if (input.background !== undefined) design.background = input.background;
  if (input.configuration !== undefined) design.configuration = input.configuration;
  design.widthMm = next.widthMm;
  design.heightMm = next.heightMm;
  design.bleedMm = rules.bleedMm;
  design.safeMm = rules.safeMm;
  if (input.elements) design.set('elements', input.elements);
  design.placeholders = placeholdersOf(next.elements as never);
  design.version += 1;
  await design.save();
  await storeThumbnail(design, product);
  return toDesignDto(design, warnings);
}

export async function archiveDesign(user: AuthUser, id: string) {
  const design = await getDesignForUser(user, id, { write: true });
  design.isArchived = true;
  await design.save();
  return { _id: design._id, archived: true };
}

export async function duplicateDesign(user: AuthUser, id: string) {
  const src = await getDesignForUser(user, id, { write: true });
  const o = src.toObject();
  const copy = await Design.create({
    owner: o.owner,
    product: o.product,
    template: o.template,
    name: `Copy of ${o.name}`.slice(0, 120),
    widthMm: o.widthMm,
    heightMm: o.heightMm,
    bleedMm: o.bleedMm,
    safeMm: o.safeMm,
    background: o.background,
    elements: o.elements,
    placeholders: o.placeholders,
    configuration: o.configuration,
    thumbnail: o.thumbnail,
    version: 1,
  });
  return toDesignDto(copy);
}

/* ---------------- Snapshots ---------------- */

function plainElements(elements: unknown[]): ElementSnapshot[] {
  return elements.map((e) => {
    const o = JSON.parse(JSON.stringify(e)) as ElementSnapshot & { _id?: unknown };
    delete o._id;
    if (o.artworkFile) o.artworkFile = String(o.artworkFile);
    return o;
  });
}

/** Snapshot from a design document without re-validating (callers validate when it matters). */
export function buildSnapshot(design: InstanceType<typeof Design> | IDesign, product: ProductDoc, assetChecksums: Record<string, string>): DesignSnapshot {
  const rules = printRules(product);
  const d = (typeof (design as { toObject?: unknown }).toObject === 'function' ? (design as InstanceType<typeof Design>).toObject() : design) as IDesign;
  return {
    designId: String(d._id),
    designVersion: d.version,
    productId: String(product._id),
    productName: product.name,
    categorySlug: product.category?.slug ?? '',
    widthMm: d.widthMm,
    heightMm: d.heightMm,
    bleedMm: rules.bleedMm,
    safeMm: rules.safeMm,
    dpi: rules.dpi,
    shape: rules.shape,
    cornerRadiusMm: rules.cornerRadiusMm,
    background: d.background ?? '#ffffff',
    elements: plainElements(d.elements ?? []),
    placeholders: d.placeholders?.length ? [...d.placeholders] : placeholdersOf(d.elements ?? []),
    assetChecksums,
  };
}

/** Snapshot of the CURRENT design state for previews (owner or admin). */
export async function previewSnapshot(design: InstanceType<typeof Design>) {
  const product = await requireProduct(design.product);
  const { checksums } = await artworkChecksums(design.elements as never, String(design.owner));
  return buildSnapshot(design, product, checksums);
}

/**
 * Immutable snapshot of a saved design for an order item / proof.
 * Throws 404 if the design is not owned by `user` (admins may snapshot any design),
 * 422 if its size does not match the configured size (+/-0.5mm) or it fails print-area validation.
 */
export async function snapshotFromDesign(designId: string, user: AuthUser, config: { productId: string; widthMm: number; heightMm: number }): Promise<DesignSnapshot> {
  const design = await Design.findById(toObjectId(designId, 'Design'));
  if (!design || design.isArchived) throw ApiError.notFound('Design');
  assertOwnerOrAdmin(user, design.owner, 'Design');
  if (String(design.product) !== String(config.productId)) {
    throw ApiError.validation('Design was created for a different product', [{ path: 'designId', message: 'Product mismatch' }]);
  }
  if (Math.abs(design.widthMm - config.widthMm) > SIZE_TOLERANCE_MM || Math.abs(design.heightMm - config.heightMm) > SIZE_TOLERANCE_MM) {
    throw ApiError.validation(`Design size ${design.widthMm} x ${design.heightMm} mm does not match the configured ${config.widthMm} x ${config.heightMm} mm`, [
      { path: 'designId', message: 'Size mismatch' },
    ]);
  }
  const product = await requireProduct(design.product);
  const { checksums } = await validateDesign({ widthMm: design.widthMm, heightMm: design.heightMm, elements: design.toObject().elements as never }, product, String(design.owner));
  return buildSnapshot(design, product, checksums);
}

/**
 * Snapshot for the upload path: one image element per artwork file, fitted ('contain') to the
 * bleed box. PDF / AI uploads are embedded as vector pages in print PDFs.
 */
export async function snapshotFromUploads(artworkFileIds: string[], user: AuthUser, config: { productId: string; widthMm: number; heightMm: number }): Promise<DesignSnapshot> {
  if (!artworkFileIds.length) throw ApiError.validation('At least one artwork file is required');
  const product = await requireProduct(config.productId);
  if (product.supportsUpload === false) throw ApiError.validation('This product does not accept uploaded artwork');
  const ids = [...new Set(artworkFileIds)].map((id) => toObjectId(id, 'Artwork file'));
  const files = await ArtworkFile.find({ _id: { $in: ids }, deletedAt: null }).lean();
  const byId = new Map(files.map((f) => [String(f._id), f]));
  const rules = printRules(product);
  const b = rules.bleedMm;
  const elements: ElementSnapshot[] = [];
  const assetChecksums: Record<string, string> = {};
  ids.forEach((oid, i) => {
    const f = byId.get(String(oid));
    if (!f) throw ApiError.notFound('Artwork file');
    assertOwnerOrAdmin(user, f.owner, 'Artwork file');
    if (f.kind === 'csv') throw ApiError.validation('A CSV file cannot be used as artwork');
    assetChecksums[String(f._id)] = f.checksum;
    elements.push({
      id: `upload-${i + 1}`,
      type: 'image',
      name: f.originalName.slice(0, 80),
      x: -b,
      y: -b,
      width: config.widthMm + 2 * b,
      height: config.heightMm + 2 * b,
      rotation: 0,
      opacity: 1,
      locked: true,
      zIndex: i,
      artworkFile: String(f._id),
      imageFit: 'contain',
    } as ElementSnapshot);
  });
  return {
    productId: String(product._id),
    productName: product.name,
    categorySlug: product.category?.slug ?? '',
    widthMm: config.widthMm,
    heightMm: config.heightMm,
    bleedMm: b,
    safeMm: rules.safeMm,
    dpi: rules.dpi,
    shape: rules.shape,
    cornerRadiusMm: rules.cornerRadiusMm,
    background: '#ffffff',
    elements,
    placeholders: [],
    assetChecksums,
  };
}

/* ---------------- Preview / export ---------------- */

export async function previewDesign(user: AuthUser, id: string, variables?: Record<string, string>) {
  const design = await getDesignForUser(user, id);
  const snap = await previewSnapshot(design);
  const r = await renderProofPreview(snap, { variables, watermark: 'PROOF' });
  const key = `users/${design.owner}/${design._id}/preview-v${design.version}-${Date.now()}.png`;
  await storage().put(BUCKETS.designs, key, r.buffer, 'image/png');
  return { url: await signedUrl({ bucket: BUCKETS.designs, key }), widthPx: r.widthPx, heightPx: r.heightPx, fits: r.fits, warnings: r.warnings };
}

const EXPORT_DPI = 150; // customer proof exports are for review, not print

export async function exportDesign(user: AuthUser, id: string, format: 'svg' | 'pdf' | 'png') {
  const design = await getDesignForUser(user, id);
  const snap = await previewSnapshot(design);
  const opts = { watermark: 'PROOF', showGuides: true, includeBleed: true };
  const r = format === 'svg' ? await renderSvg(snap, opts) : format === 'pdf' ? await renderPdf(snap, opts) : await renderPng(snap, { ...opts, dpi: EXPORT_DPI });
  const key = `users/${design.owner}/${design._id}/export-v${design.version}-${Date.now()}.${format}`;
  await storage().put(BUCKETS.designs, key, r.buffer, r.contentType);
  const safeName = design.name.replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || 'design';
  return { url: await signedUrl({ bucket: BUCKETS.designs, key }, `${safeName}-PROOF.${format}`), format, warnings: r.warnings };
}
