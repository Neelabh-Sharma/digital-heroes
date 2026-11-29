/**
 * Catalogue service: divisions, products, materials, product attributes, templates and gallery.
 * Controllers stay thin; every business rule (consistency checks, layout validation, "from" prices)
 * lives here so other modules can reuse it.
 */
import { Types } from 'mongoose';
import { ApiError } from '../utils/ApiError';
import {
  DesignElement,
  Material,
  Product,
  ProductAttribute,
  ProductCategory,
  ProductTemplate,
  Setting,
  type IMaterial,
  type IProduct,
  type IProductAttribute,
} from '../models';
import { buildContext, fromPrice, getActiveTax, loadActiveRules, resolveDiscountTiers } from './pricing.service';
import type { CreateAttributeInput, CreateProductInput, UpdateProductInput } from '../validators/catalog.validators';

/** Font families supported by the designer AND the server renderer (see BUILD_CONTRACT). */
export const DESIGNER_FONTS = ['Inter', 'Space Grotesk', 'Oswald', 'Roboto Slab', 'Bebas Neue', 'Playfair Display', 'JetBrains Mono'] as const;
/** Families shipped in a single (400) weight. */
const SINGLE_WEIGHT_FONTS = new Set(['Bebas Neue']);

type Issue = { path: string; message: string };
type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isId = (v: unknown): boolean => typeof v === 'string' && Types.ObjectId.isValid(v) && /^[a-f\d]{24}$/i.test(v);

function fail(message: string, issues: Issue[]): never {
  throw ApiError.validation(message, issues);
}

/** Flattens one nesting level for $set-style merges (`{ pricing: { setupFee } }` -> `pricing.setupFee`). Arrays are replaced. */
export function flattenPatch(patch: Record<string, unknown>, nested: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (nested.includes(k) && v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) if (v2 !== undefined) out[`${k}.${k2}`] = v2;
    } else out[k] = v;
  }
  return out;
}

/* ================================================================ categories */

export async function listCategories(includeInactive = false) {
  const filter = includeInactive ? {} : { isActive: true };
  const [categories, counts] = await Promise.all([
    ProductCategory.find(filter).sort({ sortOrder: 1, name: 1 }).lean(),
    Product.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { isActive: true } }, { $group: { _id: '$category', n: { $sum: 1 } } }]),
  ]);
  const byCat = new Map(counts.map((c) => [String(c._id), c.n]));
  return categories.map((c) => ({ ...c, productCount: byCat.get(String(c._id)) ?? 0 }));
}

export async function createCategory(input: Doc) {
  return (await ProductCategory.create(input)).toObject();
}

export async function updateCategory(id: string, patch: Doc) {
  const cat = await ProductCategory.findById(id);
  if (!cat) throw ApiError.notFound('Category');
  cat.set(flattenPatch(patch, ['printDefaults']));
  await cat.save();
  return cat.toObject();
}

/* ================================================================ materials */

export async function listMaterials(kind?: 'substrate' | 'finish', includeInactive = true) {
  const filter: Doc = {};
  if (kind) filter.kind = kind;
  if (!includeInactive) filter.isActive = true;
  return Material.find(filter).sort({ kind: 1, name: 1 }).lean();
}

export async function createMaterial(input: Doc) {
  return (await Material.create(input)).toObject();
}

export async function updateMaterial(id: string, patch: Doc) {
  const m = await Material.findById(id);
  if (!m) throw ApiError.notFound('Material');
  m.set(patch);
  await m.save();
  return m.toObject();
}

/* ================================================================ products */

const POPULATE = [
  { path: 'category' },
  { path: 'materials', match: { isActive: true } },
  { path: 'finishes', match: { isActive: true } },
];

/** Adds the listing "from" price (incl. tax) to populated lean products. */
async function withFromPrice(products: Doc[]): Promise<Doc[]> {
  if (!products.length) return products;
  const [rules, attrs] = await Promise.all([
    loadActiveRules(),
    ProductAttribute.find({ product: { $in: products.map((p) => p._id) } }).lean() as Promise<IProductAttribute[]>,
  ]);
  const attrsBy = new Map<string, IProductAttribute[]>();
  for (const a of attrs) attrsBy.set(String(a.product), [...(attrsBy.get(String(a.product)) ?? []), a]);
  return products.map((p) => {
    const mats = [...(p.materials ?? []), ...(p.finishes ?? [])].filter(Boolean) as IMaterial[];
    const ctx = buildContext(p as IProduct, mats, attrsBy.get(String(p._id)) ?? [], rules);
    return { ...p, fromPrice: fromPrice(ctx) };
  });
}

export interface ProductListOptions {
  category?: string;
  q?: string;
  page: number;
  limit: number;
  /** admin listing: include inactive products / categories */
  admin?: boolean;
  status?: 'active' | 'inactive' | 'all';
}

export async function listProducts(o: ProductListOptions) {
  const filter: Doc = {};
  if (!o.admin) filter.isActive = true;
  else if (o.status === 'active') filter.isActive = true;
  else if (o.status === 'inactive') filter.isActive = false;

  if (o.category) {
    const cat = await ProductCategory.findOne(isId(o.category) ? { _id: o.category } : { slug: o.category.toLowerCase() }).lean();
    if (!cat || (!o.admin && !cat.isActive)) return { items: [] as Doc[], total: 0 };
    filter.category = cat._id;
  } else if (!o.admin) {
    const active = await ProductCategory.find({ isActive: true }).distinct('_id');
    filter.category = { $in: active };
  }
  if (o.q) {
    const rx = new RegExp(escapeRegex(o.q), 'i');
    filter.$or = [{ name: rx }, { summary: rx }, { tags: rx }, { slug: rx }];
  }

  const [docs, total] = await Promise.all([
    Product.find(filter)
      .sort({ sortOrder: 1, name: 1 })
      .skip((o.page - 1) * o.limit)
      .limit(o.limit)
      .populate(POPULATE)
      .lean(),
    Product.countDocuments(filter),
  ]);
  return { items: await withFromPrice(docs as Doc[]), total };
}

/** GET /products/:slug -> ProductDetail. Inactive products are visible to admins only. */
export async function getProductDetail(slugOrId: string, includeInactive = false) {
  const filter: Doc = isId(slugOrId) ? { _id: slugOrId } : { slug: slugOrId.toLowerCase() };
  if (!includeInactive) filter.isActive = true;
  const doc = (await Product.findOne(filter).populate(POPULATE).lean()) as Doc | null;
  if (!doc || (!includeInactive && doc.category && doc.category.isActive === false)) throw ApiError.notFound('Product');

  const rules = await loadActiveRules();
  const [[product], attributes, templates, discountTiers, tax] = await Promise.all([
    withFromPrice([doc]),
    ProductAttribute.find({ product: doc._id }).sort({ sortOrder: 1, label: 1 }).lean(),
    ProductTemplate.find({ product: doc._id, isActive: true })
      .sort({ sortOrder: 1, name: 1 })
      .select('name product description widthMm heightMm thumbnail placeholders')
      .lean(),
    resolveDiscountTiers(doc as { _id: unknown; category: unknown }, rules),
    getActiveTax(doc as { _id: unknown; category: unknown }, rules),
  ]);
  return { product, attributes, templates, discountTiers, tax };
}

/** Cross-field checks on a full (merged) product document. */
async function assertProductConsistent(p: Doc) {
  const issues: Issue[] = [];
  const d = p.dimensions ?? {};
  if (d.minWidthMm > d.maxWidthMm) issues.push({ path: 'dimensions.maxWidthMm', message: 'Max width must be >= min width' });
  if (d.minHeightMm > d.maxHeightMm) issues.push({ path: 'dimensions.maxHeightMm', message: 'Max height must be >= min height' });
  if (d.defaultWidthMm < d.minWidthMm || d.defaultWidthMm > d.maxWidthMm)
    issues.push({ path: 'dimensions.defaultWidthMm', message: 'Default width must be within the width range' });
  if (d.defaultHeightMm < d.minHeightMm || d.defaultHeightMm > d.maxHeightMm)
    issues.push({ path: 'dimensions.defaultHeightMm', message: 'Default height must be within the height range' });
  (d.presets ?? []).forEach((ps: Doc, i: number) => {
    if (ps.widthMm < d.minWidthMm || ps.widthMm > d.maxWidthMm || ps.heightMm < d.minHeightMm || ps.heightMm > d.maxHeightMm)
      issues.push({ path: `dimensions.presets.${i}`, message: `Preset "${ps.label}" is outside the allowed size range` });
  });
  const q = p.quantity ?? {};
  if (q.min > q.max) issues.push({ path: 'quantity.max', message: 'Max quantity must be >= min quantity' });
  if (q.default != null && (q.default < q.min || q.default > q.max)) issues.push({ path: 'quantity.default', message: 'Default quantity must be within the quantity range' });
  const pr = p.print ?? {};
  if (pr.minFontSizePt > pr.maxFontSizePt) issues.push({ path: 'print.maxFontSizePt', message: 'Max font size must be >= min font size' });
  for (const f of pr.allowedFonts ?? []) {
    if (!(DESIGNER_FONTS as readonly string[]).includes(f)) issues.push({ path: 'print.allowedFonts', message: `Unsupported font "${f}"` });
  }

  if (!(await ProductCategory.exists({ _id: p.category }))) issues.push({ path: 'category', message: 'Category not found' });
  const checkMats = async (ids: unknown[] = [], kind: 'substrate' | 'finish', path: string) => {
    if (!ids.length) return;
    const found = await Material.countDocuments({ _id: { $in: ids }, kind });
    if (found !== new Set(ids.map(String)).size) issues.push({ path, message: `Every ${path} entry must be an existing ${kind}` });
  };
  await checkMats(p.materials, 'substrate', 'materials');
  await checkMats(p.finishes, 'finish', 'finishes');
  if (issues.length) fail('Product configuration is inconsistent', issues);
}

export async function createProduct(input: CreateProductInput) {
  const doc = new Product(input);
  await assertProductConsistent(doc.toObject());
  await doc.save();
  return getProductDetail(String(doc._id), true).then((r) => r.product);
}

export async function updateProduct(id: string, patch: UpdateProductInput) {
  const doc = await Product.findById(id);
  if (!doc) throw ApiError.notFound('Product');
  doc.set(flattenPatch(patch as Record<string, unknown>, ['pricing', 'dimensions', 'quantity', 'print']));
  await assertProductConsistent(doc.toObject());
  await doc.save();
  return getProductDetail(String(doc._id), true).then((r) => r.product);
}

/** DELETE = soft delete: products are referenced by historical orders and designs. */
export async function deactivateProduct(id: string) {
  const doc = await Product.findByIdAndUpdate(id, { isActive: false }, { new: true }).lean();
  if (!doc) throw ApiError.notFound('Product');
  return doc;
}

/* ================================================================ attributes */

function attributeIssues(a: Doc): Issue[] {
  const issues: Issue[] = [];
  const dv = a.defaultValue;
  const hasDefault = dv !== undefined && dv !== null && dv !== '';
  if (a.type === 'select') {
    const values = (a.options ?? []).map((o: Doc) => o.value);
    if (!values.length) issues.push({ path: 'options', message: 'Select options need at least one choice' });
    if (new Set(values).size !== values.length) issues.push({ path: 'options', message: 'Option values must be unique' });
    if (hasDefault && !values.includes(String(dv))) issues.push({ path: 'defaultValue', message: 'Default must be one of the option values' });
  }
  if (a.type === 'number') {
    const { min, max } = a.numberConfig ?? {};
    if (min != null && max != null && min > max) issues.push({ path: 'numberConfig.max', message: 'max must be >= min' });
    if (hasDefault && (typeof dv !== 'number' || (min != null && dv < min) || (max != null && dv > max)))
      issues.push({ path: 'defaultValue', message: 'Default must be a number within min/max' });
  }
  if (a.type === 'boolean' && hasDefault && typeof dv !== 'boolean') issues.push({ path: 'defaultValue', message: 'Default must be true or false' });
  if (a.type === 'text' && hasDefault && String(dv).length > (a.textConfig?.maxLength ?? 120))
    issues.push({ path: 'defaultValue', message: 'Default is longer than maxLength' });
  return issues;
}

export async function listAttributes(productId: string) {
  if (!(await Product.exists({ _id: productId }))) throw ApiError.notFound('Product');
  return ProductAttribute.find({ product: productId }).sort({ sortOrder: 1, label: 1 }).lean();
}

export async function createAttribute(productId: string, input: CreateAttributeInput) {
  if (!(await Product.exists({ _id: productId }))) throw ApiError.notFound('Product');
  const issues = attributeIssues(input);
  if (issues.length) fail('Invalid option configuration', issues);
  return (await ProductAttribute.create({ ...input, product: productId })).toObject();
}

export async function updateAttribute(attrId: string, patch: Doc) {
  const attr = await ProductAttribute.findById(attrId);
  if (!attr) throw ApiError.notFound('Attribute');
  attr.set(flattenPatch(patch, ['booleanPrice', 'numberConfig', 'textConfig']));
  const issues = attributeIssues(attr.toObject());
  if (issues.length) fail('Invalid option configuration', issues);
  await attr.save();
  return attr.toObject();
}

export async function deleteAttribute(attrId: string) {
  const attr = await ProductAttribute.findByIdAndDelete(attrId).lean();
  if (!attr) throw ApiError.notFound('Attribute');
  return attr;
}

/* ================================================================ templates */

const PLACEHOLDER_RX = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/** Unique `{{token}}` names used across text elements, in first-seen order. */
export function extractPlaceholders(elements: { type?: string; text?: string | null }[]): string[] {
  const seen = new Set<string>();
  for (const el of elements) {
    if (el.type !== 'text' || !el.text) continue;
    for (const m of el.text.matchAll(PLACEHOLDER_RX)) seen.add(m[1]);
  }
  return [...seen];
}

/** Axis-aligned bounds of a box rotated about its centre. */
function rotatedBounds(el: { x: number; y: number; width: number; height: number; rotation?: number | null }) {
  const t = ((el.rotation ?? 0) * Math.PI) / 180;
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const hw = (Math.abs(el.width * Math.cos(t)) + Math.abs(el.height * Math.sin(t))) / 2;
  const hh = (Math.abs(el.width * Math.sin(t)) + Math.abs(el.height * Math.cos(t))) / 2;
  return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
}

/**
 * Validates template elements with the mongoose DesignElement schema and the print-area rules
 * (text inside the safe box, images/shapes inside the bleed box, allowed fonts and sizes).
 * Returns normalised elements (schema defaults applied, unknown fields dropped).
 */
export function validateTemplateLayout(product: Pick<IProduct, 'print' | 'dimensions'>, widthMm: number, heightMm: number, raw: unknown[]) {
  const issues: Issue[] = [];
  const d = product.dimensions!;
  if (widthMm < d.minWidthMm || widthMm > d.maxWidthMm) issues.push({ path: 'widthMm', message: `Width must be ${d.minWidthMm}-${d.maxWidthMm} mm for this product` });
  if (heightMm < d.minHeightMm || heightMm > d.maxHeightMm) issues.push({ path: 'heightMm', message: `Height must be ${d.minHeightMm}-${d.maxHeightMm} mm for this product` });

  const pr = (product.print ?? {}) as Doc;
  const bleed = pr.bleedMm ?? 0;
  const safe = pr.safeMm ?? 0;
  const fonts = pr.allowedFonts?.length ? pr.allowedFonts : [...DESIGNER_FONTS];
  const minPt = pr.minFontSizePt ?? 1;
  const maxPt = pr.maxFontSizePt ?? 1000;
  const EPS = 0.01;
  const ids = new Set<string>();
  const elements: Doc[] = [];

  raw.forEach((input, i) => {
    const at = `elements.${i}`;
    const doc = new DesignElement(input as Doc);
    const err = doc.validateSync();
    if (err) {
      for (const [p, e] of Object.entries(err.errors)) issues.push({ path: `${at}.${p}`, message: e.message });
      return;
    }
    const el = doc.toObject() as Doc;
    delete el._id;
    elements.push(el);
    if (ids.has(el.id)) issues.push({ path: `${at}.id`, message: `Duplicate element id "${el.id}"` });
    ids.add(el.id);
    const b = rotatedBounds(el as never);

    if (el.type === 'text') {
      if (!el.text) issues.push({ path: `${at}.text`, message: 'Text elements need text' });
      if (!el.fontFamily || !fonts.includes(el.fontFamily)) issues.push({ path: `${at}.fontFamily`, message: `Font must be one of: ${fonts.join(', ')}` });
      else if (SINGLE_WEIGHT_FONTS.has(el.fontFamily) && el.fontWeight === 700)
        issues.push({ path: `${at}.fontWeight`, message: `${el.fontFamily} is only available in weight 400` });
      for (const f of ['fontSize', 'minFontSize', 'maxFontSize'] as const) {
        const v = el[f];
        if (f === 'fontSize' && v == null) issues.push({ path: `${at}.fontSize`, message: 'Text elements need a font size' });
        if (v != null && (v < minPt || v > maxPt)) issues.push({ path: `${at}.${f}`, message: `Font size must be ${minPt}-${maxPt} pt for this product` });
      }
      if (el.minFontSize != null && el.maxFontSize != null && el.minFontSize > el.maxFontSize)
        issues.push({ path: `${at}.minFontSize`, message: 'minFontSize must be <= maxFontSize' });
      if (b.x0 < safe - EPS || b.y0 < safe - EPS || b.x1 > widthMm - safe + EPS || b.y1 > heightMm - safe + EPS)
        issues.push({ path: at, message: `Text "${el.name ?? el.id}" must stay inside the ${safe} mm safe area` });
    } else if (b.x0 < -bleed - EPS || b.y0 < -bleed - EPS || b.x1 > widthMm + bleed + EPS || b.y1 > heightMm + bleed + EPS) {
      issues.push({ path: at, message: `${el.type === 'image' ? 'Image' : 'Shape'} "${el.name ?? el.id}" must stay inside the bleed area` });
    }
  });
  return { elements, placeholders: extractPlaceholders(elements), issues };
}

async function resolveProductRef(ref: string) {
  const p = (await Product.findOne(isId(ref) ? { _id: ref } : { slug: ref.toLowerCase() }).lean()) as IProduct | null;
  if (!p) throw ApiError.notFound('Product');
  return p;
}

export async function listTemplates(productRef?: string, includeInactive = false) {
  const filter: Doc = {};
  if (!includeInactive) filter.isActive = true;
  if (productRef) filter.product = (await resolveProductRef(productRef))._id;
  return ProductTemplate.find(filter).sort({ sortOrder: 1, name: 1 }).limit(500).lean();
}

export async function getTemplate(id: string, includeInactive = false) {
  const t = await ProductTemplate.findById(id).lean();
  if (!t || (!includeInactive && !t.isActive)) throw ApiError.notFound('Template');
  return t;
}

export async function createTemplate(input: Doc) {
  const product = await resolveProductRef(input.product);
  const v = validateTemplateLayout(product, input.widthMm, input.heightMm, input.elements ?? []);
  if (v.issues.length) fail('Template layout is invalid', v.issues);
  const t = await ProductTemplate.create({ ...input, product: product._id, elements: v.elements, placeholders: v.placeholders });
  return t.toObject();
}

export async function updateTemplate(id: string, patch: Doc) {
  const t = await ProductTemplate.findById(id);
  if (!t) throw ApiError.notFound('Template');
  const next = { ...t.toObject(), ...patch } as Doc;
  const product = await resolveProductRef(String(next.product));
  const v = validateTemplateLayout(product, next.widthMm, next.heightMm, next.elements ?? []);
  if (v.issues.length) fail('Template layout is invalid', v.issues);
  t.set({ ...patch, product: product._id, elements: v.elements, placeholders: v.placeholders });
  await t.save();
  return t.toObject();
}

/** Soft delete: existing designs keep a reference to the template they started from. */
export async function deactivateTemplate(id: string) {
  const t = await ProductTemplate.findByIdAndUpdate(id, { isActive: false }, { new: true }).lean();
  if (!t) throw ApiError.notFound('Template');
  return t;
}

/* ================================================================ gallery */

export interface GalleryItem {
  id: string;
  title: string;
  categorySlug: string;
  image: string;
  client?: string;
  description?: string;
  specs?: string[];
}

export async function listGallery(categorySlug?: string): Promise<GalleryItem[]> {
  const s = await Setting.findOne({ key: 'gallery' }).lean();
  const items = Array.isArray(s?.value) ? (s!.value as GalleryItem[]) : [];
  return categorySlug ? items.filter((g) => g.categorySlug === categorySlug.toLowerCase()) : items;
}
