/**
 * Product configuration helpers shared by the configurator, cart and home-page demo.
 */
import type { ProductAttribute, ProductDetail, QuoteRequest } from '@/types/api';
import { defaultAttributeValue, type AttributeValue } from '@/components/pricing/AttributeField';

export interface ProductConfig {
  widthMm: number;
  heightMm: number;
  quantity: number;
  materialId?: string;
  finishId?: string;
  options: Record<string, AttributeValue | undefined>;
}

export function defaultConfig(detail: ProductDetail): ProductConfig {
  const p = detail.product;
  const options: ProductConfig['options'] = {};
  for (const a of detail.attributes) options[a.key] = defaultAttributeValue(a);
  return {
    widthMm: p.dimensions.defaultWidthMm,
    heightMm: p.dimensions.defaultHeightMm,
    quantity: p.quantity.default,
    materialId: p.materials[0]?._id,
    finishId: p.finishes[0]?._id,
    options,
  };
}

/** Options without empty values (the API treats absent keys as "not chosen"). */
export function cleanOptions(options: ProductConfig['options']): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(options)) if (v !== undefined && v !== '') out[k] = v;
  return out;
}

export function toQuoteRequest(productId: string, c: ProductConfig): QuoteRequest {
  const options = cleanOptions(c.options);
  return {
    productId,
    widthMm: c.widthMm,
    heightMm: c.heightMm,
    quantity: c.quantity,
    ...(c.materialId ? { materialId: c.materialId } : {}),
    ...(c.finishId ? { finishId: c.finishId } : {}),
    ...(Object.keys(options).length ? { options } : {}),
  };
}

/** Required attributes that still have no value. */
export function missingRequired(attributes: ProductAttribute[], options: ProductConfig['options']) {
  return attributes.filter((a) => a.required && (options[a.key] === undefined || options[a.key] === ''));
}

/** Human summary like ["Ink: Blue", "Safety-pin holes"] for cart lines. */
export function optionSummary(attributes: ProductAttribute[], options: ProductConfig['options']): string[] {
  const out: string[] = [];
  for (const a of attributes) {
    const v = options[a.key];
    if (v === undefined || v === '' || v === false) continue;
    if (a.type === 'select') out.push(`${a.label}: ${a.options.find((o) => o.value === v)?.label ?? String(v)}`);
    else if (a.type === 'boolean') out.push(a.label);
    else out.push(`${a.label}: ${String(v)}`);
  }
  return out;
}

/** base64url(JSON) - UTF-8 safe, no padding. */
export function encodeOpts(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Designer deep link per BUILD_CONTRACT: /designer/<slug>?w&h&qty&material&finish&opts&template */
export function designerLink(slug: string, c: ProductConfig, templateId?: string) {
  const params = new URLSearchParams({ w: String(c.widthMm), h: String(c.heightMm), qty: String(c.quantity) });
  if (c.materialId) params.set('material', c.materialId);
  if (c.finishId) params.set('finish', c.finishId);
  const opts = cleanOptions(c.options);
  if (Object.keys(opts).length) params.set('opts', encodeOpts(opts));
  if (templateId) params.set('template', templateId);
  return `/designer/${slug}?${params.toString()}`;
}
