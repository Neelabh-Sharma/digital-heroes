/**
 * Pricing engine. All amounts are integer minor units (paise). Prices are ALWAYS computed
 * server-side from the product configuration - any totals a client sends are ignored.
 *
 * Formula (per order line):
 *   area            = (widthMm / 10) * (heightMm / 10)                         [cm2, unrounded]
 *   optMult         = product of priceMultiplier of every chosen select option
 *   baseRaw         = max(minUnitPrice, baseUnitPrice + area * ratePerSqCm) * optMult
 *   materialRaw     = baseRaw * (material.priceMultiplier - 1) + area * material.pricePerSqCm + material.pricePerUnit
 *   finishRaw       = same as material, using the finish
 *   optionsPerUnit  = sum of option pricePerUnit (+ number options: (value - min) * pricePerUnitPerStep)
 *   unit.subtotal   = unit.base + unit.material + unit.finish + unit.options
 *   subtotal        = unit.subtotal * qty + setupFee + optionsPerOrder
 *   discount        = unit.subtotal * qty * tier% (volume discount never applies to set-up / per-order fees)
 *   net             = subtotal - discount
 *   tax             = net * taxRate
 *   total           = net + tax
 *
 * Deterministic rounding: each per-unit component (base, material, finish, every option) is rounded
 * half-away-from-zero to whole paise ONCE, before multiplying by quantity, so every line equals
 * unit x qty exactly. Discount and tax are each rounded once at line level. unitPrice and
 * unitPriceInclTax are display values (net / qty and total / qty, rounded).
 *
 * Rules are read from the database on every call (no caching) so admin edits apply immediately.
 */
import { Types } from 'mongoose';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';
import {
  Material,
  PricingRule,
  Product,
  ProductAttribute,
  type IMaterial,
  type IPricingRule,
  type IProduct,
  type IProductAttribute,
} from '../models';

export interface QuoteInput {
  productId: string;
  widthMm: number;
  heightMm: number;
  quantity: number;
  materialId?: string;
  finishId?: string;
  options?: Record<string, string | number | boolean>;
}

export interface DiscountTierOut {
  minQty: number;
  maxQty?: number;
  percent: number;
}

export interface PriceQuote {
  productId: string;
  currency: string;
  quantity: number;
  widthMm: number;
  heightMm: number;
  areaSqCm: number;
  unit: { base: number; material: number; finish: number; options: number; subtotal: number };
  setupFee: number;
  optionsPerOrder: number;
  subtotal: number;
  discount: { percent: number; amount: number; tier?: DiscountTierOut; nextTier?: DiscountTierOut & { unitsAway: number } };
  net: number;
  tax: { rate: number; label: string; amount: number };
  total: number;
  unitPrice: number;
  unitPriceInclTax: number;
  material?: { id: string; name: string };
  finish?: { id: string; name: string };
  options: { key: string; label: string; valueLabel: string; perUnit: number; perOrder: number }[];
  lines: { label: string; amount: number }[];
}

/** Used when no active tax rule exists (Indian GST standard rate for printed matter). */
export const DEFAULT_TAX = { rate: 0.18, label: 'GST' } as const;

type RuleLean = IPricingRule & { updatedAt?: Date };
type ProductRef = { _id: unknown; category?: unknown };

export interface ActiveRules {
  discounts: RuleLean[];
  taxes: RuleLean[];
}

/** Everything needed to price a product without further DB access (used for listings in bulk). */
export interface PricingContext {
  product: IProduct;
  /** active substrates of the product, in the product's order (first = default) */
  materials: IMaterial[];
  /** active finishes of the product, in the product's order (first = default) */
  finishes: IMaterial[];
  attributes: IProductAttribute[];
  rules: ActiveRules;
}

type Issue = { path: string; message: string };

/* ------------------------------------------------------------------ helpers */

/** Round half away from zero, tolerant of binary float noise (e.g. 12.4999999998). */
export function roundMinor(v: number): number {
  const r = Math.round(Math.abs(v) + 1e-9);
  return v < 0 ? -r : r;
}

const refId = (v: unknown): string | undefined => {
  if (v == null) return undefined;
  if (typeof v === 'object' && '_id' in (v as object)) return String((v as { _id: unknown })._id);
  return String(v);
};

/** value lies on min + k*step (float tolerant) */
function onStep(value: number, min: number, step: number): boolean {
  if (!step || step <= 0) return true;
  const k = (value - min) / step;
  return Math.abs(k - Math.round(k)) < 1e-6;
}

const fmtCm2 = (a: number) => (Math.round(a * 100) / 100).toFixed(2);

function cleanTier(t: { minQty: number; maxQty?: number | null; percent: number }): DiscountTierOut {
  return t.maxQty != null ? { minQty: t.minQty, maxQty: t.maxQty, percent: t.percent } : { minQty: t.minQty, percent: t.percent };
}

/* ------------------------------------------------------------------ rules */

export async function loadActiveRules(): Promise<ActiveRules> {
  const rules = (await PricingRule.find({ isActive: true }).lean()) as RuleLean[];
  return {
    discounts: rules.filter((r) => r.type === 'volume_discount'),
    taxes: rules.filter((r) => r.type === 'tax' && typeof r.taxRate === 'number'),
  };
}

const byPriority = (a: RuleLean, b: RuleLean) =>
  (b.priority ?? 0) - (a.priority ?? 0) || new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime();

/** Scope resolution: product > category > global; highest priority (then most recently edited) wins. */
export function pickRule(rules: RuleLean[], product?: ProductRef | null): RuleLean | undefined {
  const pid = product ? refId(product._id) : undefined;
  const cid = product ? refId(product.category) : undefined;
  const scoped = [
    pid ? rules.filter((r) => r.scope === 'product' && refId(r.product) === pid) : [],
    cid ? rules.filter((r) => r.scope === 'category' && refId(r.category) === cid) : [],
    rules.filter((r) => (r.scope ?? 'global') === 'global'),
  ];
  for (const set of scoped) if (set.length) return [...set].sort(byPriority)[0];
  return undefined;
}

/** Volume discount tiers that apply to a product (sorted by minQty). Empty = no volume discount. */
export async function resolveDiscountTiers(product?: ProductRef | null, rules?: ActiveRules): Promise<DiscountTierOut[]> {
  const r = rules ?? (await loadActiveRules());
  return tiersFor(pickRule(r.discounts, product));
}

function tiersFor(rule?: RuleLean): DiscountTierOut[] {
  if (!rule) return [];
  return [...(rule.tiers ?? [])].sort((a, b) => a.minQty - b.minQty).map(cleanTier);
}

/** Active tax for a product (or the global tax when no product given). Falls back to GST 18%. */
export async function getActiveTax(product?: ProductRef | null, rules?: ActiveRules): Promise<{ rate: number; label: string }> {
  const r = rules ?? (await loadActiveRules());
  return taxFor(pickRule(r.taxes, product));
}

function taxFor(rule?: RuleLean): { rate: number; label: string } {
  if (!rule || typeof rule.taxRate !== 'number') return { ...DEFAULT_TAX };
  return { rate: rule.taxRate, label: rule.taxLabel || DEFAULT_TAX.label };
}

/** Current tier for qty + the next better tier (if reachable within the product's max quantity). */
export function discountFor(tiers: DiscountTierOut[], qty: number, maxQty = Infinity) {
  const tier = tiers.find((t) => qty >= t.minQty && (t.maxQty == null || qty <= t.maxQty));
  const percent = tier?.percent ?? 0;
  const next = tiers.find((t) => t.minQty > qty && t.percent > percent && t.minQty <= maxQty);
  return {
    percent,
    tier,
    nextTier: next ? { ...next, unitsAway: next.minQty - qty } : undefined,
  };
}

/* ------------------------------------------------------------------ context */

/** Loads product + materials + attributes + active rules. 404 if the product is missing/inactive. */
export async function loadPricingContext(productId: string, rules?: ActiveRules): Promise<PricingContext> {
  if (!productId || !Types.ObjectId.isValid(productId)) throw ApiError.notFound('Product');
  const product = (await Product.findOne({ _id: productId, isActive: true }).lean()) as IProduct | null;
  if (!product) throw ApiError.notFound('Product');
  const ids = [...(product.materials ?? []), ...(product.finishes ?? [])];
  const [mats, attributes, activeRules] = await Promise.all([
    Material.find({ _id: { $in: ids }, isActive: true }).lean() as Promise<IMaterial[]>,
    ProductAttribute.find({ product: product._id }).sort({ sortOrder: 1, label: 1 }).lean() as Promise<IProductAttribute[]>,
    rules ? Promise.resolve(rules) : loadActiveRules(),
  ]);
  return buildContext(product, mats, attributes, activeRules);
}

/** Builds a context from already-loaded documents (materials may be a superset). */
export function buildContext(product: IProduct, materials: IMaterial[], attributes: IProductAttribute[], rules: ActiveRules): PricingContext {
  const byId = new Map(materials.filter((m) => m.isActive !== false).map((m) => [String(m._id), m]));
  const ordered = (refs: unknown[] | undefined, kind: 'substrate' | 'finish') =>
    (refs ?? [])
      .map((ref) => byId.get(refId(ref) ?? ''))
      .filter((m): m is IMaterial => !!m && m.kind === kind);
  return {
    product,
    materials: ordered(product.materials as unknown[], 'substrate'),
    finishes: ordered(product.finishes as unknown[], 'finish'),
    attributes: [...attributes].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.label.localeCompare(b.label)),
    rules,
  };
}

/* ------------------------------------------------------------------ core */

interface OptionResult {
  key: string;
  label: string;
  valueLabel: string;
  perUnit: number;
  perOrder: number;
  multiplier: number;
}

function isMissing(v: unknown) {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
}

function evaluateOptions(attributes: IProductAttribute[], supplied: Record<string, unknown>, issues: Issue[]): OptionResult[] {
  const known = new Set(attributes.map((a) => a.key));
  for (const key of Object.keys(supplied)) {
    if (!known.has(key)) issues.push({ path: `options.${key}`, message: `Unknown option "${key}" for this product` });
  }

  const out: OptionResult[] = [];
  for (const attr of attributes) {
    const path = `options.${attr.key}`;
    let raw: unknown = supplied[attr.key];
    if (isMissing(raw)) raw = attr.defaultValue;
    if (isMissing(raw)) {
      if (attr.required) issues.push({ path, message: `${attr.label} is required` });
      continue;
    }

    switch (attr.type) {
      case 'select': {
        const opt = (attr.options ?? []).find((o) => o.value === String(raw));
        if (!opt) {
          issues.push({ path, message: `"${String(raw)}" is not a valid choice for ${attr.label}` });
          break;
        }
        out.push({
          key: attr.key,
          label: attr.label,
          valueLabel: opt.label,
          perUnit: roundMinor(opt.pricePerUnit ?? 0),
          perOrder: roundMinor(opt.pricePerOrder ?? 0),
          multiplier: opt.priceMultiplier ?? 1,
        });
        break;
      }
      case 'boolean': {
        const b = raw === true || raw === 'true' || raw === 1 || raw === '1' ? true : raw === false || raw === 'false' || raw === 0 || raw === '0' ? false : null;
        if (b === null) {
          issues.push({ path, message: `${attr.label} must be true or false` });
          break;
        }
        out.push({
          key: attr.key,
          label: attr.label,
          valueLabel: b ? 'Yes' : 'No',
          perUnit: b ? roundMinor(attr.booleanPrice?.pricePerUnit ?? 0) : 0,
          perOrder: b ? roundMinor(attr.booleanPrice?.pricePerOrder ?? 0) : 0,
          multiplier: 1,
        });
        break;
      }
      case 'number': {
        const n = typeof raw === 'number' ? raw : Number(raw);
        const min = attr.numberConfig?.min ?? 0;
        const max = attr.numberConfig?.max;
        if (!Number.isFinite(n)) {
          issues.push({ path, message: `${attr.label} must be a number` });
          break;
        }
        if (n < min || (max != null && n > max)) {
          issues.push({ path, message: `${attr.label} must be between ${min} and ${max ?? 'unlimited'}` });
          break;
        }
        // Priced per step ABOVE the minimum (the minimum is included in the base price).
        out.push({
          key: attr.key,
          label: attr.label,
          valueLabel: String(n),
          perUnit: roundMinor((n - min) * (attr.numberConfig?.pricePerUnitPerStep ?? 0)),
          perOrder: 0,
          multiplier: 1,
        });
        break;
      }
      case 'text': {
        const s = String(raw);
        const maxLength = attr.textConfig?.maxLength ?? 120;
        if (s.length > maxLength) {
          issues.push({ path, message: `${attr.label} must be at most ${maxLength} characters` });
          break;
        }
        out.push({ key: attr.key, label: attr.label, valueLabel: s, perUnit: 0, perOrder: 0, multiplier: 1 });
        break;
      }
    }
  }
  return out;
}

function validateConfiguration(ctx: PricingContext, input: QuoteInput, issues: Issue[]) {
  const d = ctx.product.dimensions!;
  const q = ctx.product.quantity;
  const step = d.stepMm ?? 1;
  const checkDim = (field: 'widthMm' | 'heightMm', value: number, min: number, max: number) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return issues.push({ path: field, message: `${field} must be a number` });
    if (value < min || value > max) return issues.push({ path: field, message: `${field === 'widthMm' ? 'Width' : 'Height'} must be between ${min} and ${max} mm` });
    if (!onStep(value, min, step)) issues.push({ path: field, message: `${field === 'widthMm' ? 'Width' : 'Height'} must be in ${step} mm steps` });
  };
  checkDim('widthMm', input.widthMm, d.minWidthMm, d.maxWidthMm);
  checkDim('heightMm', input.heightMm, d.minHeightMm, d.maxHeightMm);

  const qMin = q?.min ?? 1;
  const qMax = q?.max ?? 10000;
  const qStep = q?.step ?? 1;
  if (typeof input.quantity !== 'number' || !Number.isInteger(input.quantity)) {
    issues.push({ path: 'quantity', message: 'Quantity must be a whole number' });
  } else if (input.quantity < qMin || input.quantity > qMax) {
    issues.push({ path: 'quantity', message: `Quantity must be between ${qMin} and ${qMax}` });
  } else if (!onStep(input.quantity, qMin, qStep)) {
    issues.push({ path: 'quantity', message: `Quantity must be ${qMin} plus multiples of ${qStep}` });
  }
}

function pickMaterial(list: IMaterial[], id: string | undefined, field: 'materialId' | 'finishId', issues: Issue[]): IMaterial | undefined {
  if (!list.length) {
    if (id) issues.push({ path: field, message: `This product has no ${field === 'materialId' ? 'material' : 'finish'} options` });
    return undefined;
  }
  if (!id) return list[0]; // product default = first listed
  const m = list.find((x) => String(x._id) === String(id));
  if (!m) issues.push({ path: field, message: `${field === 'materialId' ? 'Material' : 'Finish'} is not available for this product` });
  return m;
}

/**
 * Pure pricing against a loaded context. Throws 422 VALIDATION_ERROR with `details`
 * ([{ path, message }]) when the configuration is not valid for the product.
 */
export function priceWithContext(ctx: PricingContext, input: QuoteInput): PriceQuote {
  const issues: Issue[] = [];
  validateConfiguration(ctx, input, issues);
  const material = pickMaterial(ctx.materials, input.materialId, 'materialId', issues);
  const finish = pickMaterial(ctx.finishes, input.finishId, 'finishId', issues);
  const options = evaluateOptions(ctx.attributes, (input.options ?? {}) as Record<string, unknown>, issues);
  if (issues.length) throw ApiError.validation('This configuration is not available for the product', issues);

  const p = ctx.product.pricing!;
  const qty = input.quantity;
  const area = (input.widthMm / 10) * (input.heightMm / 10);
  const optMult = options.reduce((m, o) => m * o.multiplier, 1);

  const baseRaw = Math.max(p.minUnitPrice ?? 0, (p.baseUnitPrice ?? 0) + area * (p.ratePerSqCm ?? 0)) * optMult;
  const surcharge = (m?: IMaterial) =>
    m ? roundMinor(baseRaw * ((m.priceMultiplier ?? 1) - 1) + area * (m.pricePerSqCm ?? 0) + (m.pricePerUnit ?? 0)) : 0;

  const unitBase = roundMinor(baseRaw);
  const unitMaterial = surcharge(material);
  const unitFinish = surcharge(finish);
  const unitOptions = options.reduce((s, o) => s + o.perUnit, 0);
  const unitSubtotal = unitBase + unitMaterial + unitFinish + unitOptions;

  const setupFee = roundMinor(p.setupFee ?? 0);
  const optionsPerOrder = options.reduce((s, o) => s + o.perOrder, 0);
  const perUnitPortion = unitSubtotal * qty;
  const subtotal = perUnitPortion + setupFee + optionsPerOrder;

  const tiers = tiersFor(pickRule(ctx.rules.discounts, ctx.product));
  const d = discountFor(tiers, qty, ctx.product.quantity?.max ?? Infinity);
  const discountAmount = d.percent > 0 ? roundMinor((perUnitPortion * d.percent) / 100) : 0;
  const net = subtotal - discountAmount;

  const tax = taxFor(pickRule(ctx.rules.taxes, ctx.product));
  const taxAmount = roundMinor(net * tax.rate);
  const total = net + taxAmount;

  const lines: PriceQuote['lines'] = [
    { label: `Print ${input.widthMm} x ${input.heightMm} mm (${fmtCm2(area)} cm2) x ${qty}`, amount: unitBase * qty },
  ];
  if (material) lines.push({ label: `Material: ${material.name} x ${qty}`, amount: unitMaterial * qty });
  if (finish) lines.push({ label: `Finish: ${finish.name} x ${qty}`, amount: unitFinish * qty });
  for (const o of options) {
    if (o.perUnit) lines.push({ label: `${o.label}: ${o.valueLabel} x ${qty}`, amount: o.perUnit * qty });
    if (o.perOrder) lines.push({ label: `${o.label}: ${o.valueLabel} (one-off)`, amount: o.perOrder });
  }
  if (setupFee) lines.push({ label: 'Set-up & pre-press (one-off)', amount: setupFee });
  if (discountAmount) {
    const t = d.tier!;
    lines.push({ label: `Volume discount ${d.percent}% (${t.minQty}${t.maxQty != null ? `-${t.maxQty}` : '+'} units)`, amount: -discountAmount });
  }
  lines.push({ label: `${tax.label} ${roundMinor(tax.rate * 10000) / 100}%`, amount: taxAmount });

  return {
    productId: String(ctx.product._id),
    currency: env.CURRENCY,
    quantity: qty,
    widthMm: input.widthMm,
    heightMm: input.heightMm,
    areaSqCm: Math.round(area * 100) / 100,
    unit: { base: unitBase, material: unitMaterial, finish: unitFinish, options: unitOptions, subtotal: unitSubtotal },
    setupFee,
    optionsPerOrder,
    subtotal,
    discount: {
      percent: d.percent,
      amount: discountAmount,
      ...(d.tier ? { tier: d.tier } : {}),
      ...(d.nextTier ? { nextTier: d.nextTier } : {}),
    },
    net,
    tax: { rate: tax.rate, label: tax.label, amount: taxAmount },
    total,
    unitPrice: roundMinor(net / qty),
    unitPriceInclTax: roundMinor(total / qty),
    ...(material ? { material: { id: String(material._id), name: material.name } } : {}),
    ...(finish ? { finish: { id: String(finish._id), name: finish.name } } : {}),
    options: options.map(({ key, label, valueLabel, perUnit, perOrder }) => ({ key, label, valueLabel, perUnit, perOrder })),
    lines,
  };
}

/** Validates the configuration against the product (422 on invalid) and returns a full breakdown. */
export async function quote(input: QuoteInput): Promise<PriceQuote> {
  const ctx = await loadPricingContext(input.productId);
  return priceWithContext(ctx, input);
}

/**
 * Listing "from" price: total INCLUDING tax at the default size and minimum quantity with the
 * cheapest material/finish combination and default options. Undefined when no valid combination
 * exists (e.g. a required option without a default).
 */
export function fromPrice(ctx: PricingContext): number | undefined {
  const d = ctx.product.dimensions!;
  const mats = ctx.materials.length ? ctx.materials.map((m) => String(m._id)) : [undefined];
  const fins = ctx.finishes.length ? ctx.finishes.map((m) => String(m._id)) : [undefined];
  let best: number | undefined;
  for (const materialId of mats) {
    for (const finishId of fins) {
      try {
        const q = priceWithContext(ctx, {
          productId: String(ctx.product._id),
          widthMm: d.defaultWidthMm,
          heightMm: d.defaultHeightMm,
          quantity: ctx.product.quantity?.min ?? 1,
          materialId,
          finishId,
        });
        if (best === undefined || q.total < best) best = q.total;
      } catch {
        /* combination not priceable - skip */
      }
    }
  }
  return best;
}
