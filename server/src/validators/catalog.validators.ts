/** Zod schemas for the catalogue API (products, categories, materials, attributes, templates). */
import { z } from 'zod';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const slug = z.string().trim().toLowerCase().min(2).max(80).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers and hyphens');
const minor = z.number().int('Use whole minor units (paise)').min(0);
const hexColor = z.string().trim().regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i, 'Use a hex colour like #1F2A44');
const shortText = (max: number) => z.string().trim().max(max);

export const idParams = z.object({ id: objectId });
export const attrParams = z.object({ attrId: objectId });
export const slugParams = z.object({ slug: z.string().trim().toLowerCase().min(1).max(120) });

/** Makes every field of a raw shape optional (keeps precise types, unlike Object.fromEntries). */
export function allOptional<T extends z.ZodRawShape>(shape: T) {
  return Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, v.optional()])) as { [K in keyof T]: z.ZodOptional<T[K]> };
}

const boolQuery = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => v === true || v === 'true' || v === '1');

/* ------------------------------------------------------------- products */

export const productListQuery = z.object({
  category: z.string().trim().max(80).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const adminProductListQuery = productListQuery.extend({
  status: z.enum(['active', 'inactive', 'all']).optional(),
});

const pricingSchema = z.object({
  baseUnitPrice: minor,
  ratePerSqCm: z.number().min(0).max(100000),
  setupFee: minor,
  minUnitPrice: minor,
});

const presetSchema = z.object({ label: shortText(60).min(1), widthMm: z.number().positive(), heightMm: z.number().positive() });

const dimensionsSchema = z.object({
  minWidthMm: z.number().min(5),
  maxWidthMm: z.number().positive().max(5000),
  minHeightMm: z.number().min(5),
  maxHeightMm: z.number().positive().max(5000),
  stepMm: z.number().min(0.5).max(100),
  defaultWidthMm: z.number().positive(),
  defaultHeightMm: z.number().positive(),
  presets: z.array(presetSchema).max(20),
});

const quantitySchema = z.object({
  min: z.number().int().min(1),
  max: z.number().int().min(1).max(1_000_000),
  step: z.number().int().min(1),
  default: z.number().int().min(1),
});

const printSchema = z.object({
  bleedMm: z.number().min(0).max(20),
  safeMm: z.number().min(0).max(30),
  dpi: z.number().int().min(72).max(1200),
  shape: z.enum(['rect', 'rounded', 'circle']),
  cornerRadiusMm: z.number().min(0).max(200),
  allowedFonts: z.array(z.string().trim().max(60)).max(20),
  minFontSizePt: z.number().min(1).max(1000),
  maxFontSizePt: z.number().min(1).max(1000),
});

const productFields = {
  slug,
  name: shortText(120).min(2),
  category: objectId,
  summary: shortText(300),
  description: shortText(5000),
  highlights: z.array(shortText(200).min(1)).max(12),
  images: z.array(shortText(500).min(1)).max(12),
  tags: z.array(shortText(40).min(1)).max(30),
  materials: z.array(objectId).max(30),
  finishes: z.array(objectId).max(30),
  supportsDesigner: z.boolean(),
  supportsUpload: z.boolean(),
  supportsVariableData: z.boolean(),
  leadTimeDays: z.number().int().min(0).max(120),
  isActive: z.boolean(),
  sortOrder: z.number().int(),
};

export const createProductSchema = z.object({
  ...productFields,
  summary: productFields.summary.optional(),
  description: productFields.description.optional(),
  highlights: productFields.highlights.optional(),
  images: productFields.images.optional(),
  tags: productFields.tags.optional(),
  materials: productFields.materials.optional(),
  finishes: productFields.finishes.optional(),
  supportsDesigner: productFields.supportsDesigner.optional(),
  supportsUpload: productFields.supportsUpload.optional(),
  supportsVariableData: productFields.supportsVariableData.optional(),
  leadTimeDays: productFields.leadTimeDays.optional(),
  isActive: productFields.isActive.optional(),
  sortOrder: productFields.sortOrder.optional(),
  pricing: pricingSchema.partial({ ratePerSqCm: true, setupFee: true, minUnitPrice: true }),
  dimensions: dimensionsSchema.partial({ stepMm: true, presets: true }),
  quantity: quantitySchema.partial().optional(),
  print: printSchema.partial().optional(),
});

/** PATCH: every field optional; nested objects are merged field-by-field (arrays are replaced). */
export const updateProductSchema = z
  .object({
    ...allOptional(productFields),
    pricing: pricingSchema.partial().optional(),
    dimensions: dimensionsSchema.partial().optional(),
    quantity: quantitySchema.partial().optional(),
    print: printSchema.partial().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

/* ------------------------------------------------------------- categories */

const categoryFields = {
  slug,
  name: shortText(80).min(2),
  tagline: shortText(160),
  description: shortText(2000),
  image: shortText(500),
  accent: hexColor,
  sortOrder: z.number().int(),
  isActive: z.boolean(),
  printDefaults: z
    .object({ bleedMm: z.number().min(0).max(20), safeMm: z.number().min(0).max(30), dpi: z.number().int().min(72).max(1200) })
    .partial(),
};

export const createCategorySchema = z.object({
  slug: categoryFields.slug,
  name: categoryFields.name,
  tagline: categoryFields.tagline.optional(),
  description: categoryFields.description.optional(),
  image: categoryFields.image.optional(),
  accent: categoryFields.accent.optional(),
  sortOrder: categoryFields.sortOrder.optional(),
  isActive: categoryFields.isActive.optional(),
  printDefaults: categoryFields.printDefaults.optional(),
});
export const updateCategorySchema = createCategorySchema.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const categoryListQuery = z.object({ all: boolQuery });

/* ------------------------------------------------------------- materials */

export const createMaterialSchema = z.object({
  slug,
  name: shortText(80).min(2),
  kind: z.enum(['substrate', 'finish']),
  description: shortText(500).optional(),
  swatch: hexColor.optional(),
  thicknessMm: z.number().min(0).max(100).optional(),
  priceMultiplier: z.number().min(0.1).max(20).optional(),
  pricePerSqCm: z.number().min(0).max(100000).optional(),
  pricePerUnit: minor.optional(),
  isActive: z.boolean().optional(),
});
export const updateMaterialSchema = createMaterialSchema.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const materialListQuery = z.object({ kind: z.enum(['substrate', 'finish']).optional(), all: boolQuery });

/* ------------------------------------------------------------- attributes */

const optionValueSchema = z.object({
  value: shortText(60).min(1),
  label: shortText(120).min(1),
  pricePerUnit: minor.optional(),
  pricePerOrder: minor.optional(),
  priceMultiplier: z.number().min(0.1).max(20).optional(),
});

const attributeFields = {
  key: z.string().trim().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, 'Key must start with a letter (letters, numbers, _)').max(40),
  label: shortText(120).min(1),
  type: z.enum(['select', 'boolean', 'number', 'text']),
  helpText: shortText(300).optional(),
  required: z.boolean().optional(),
  defaultValue: z.union([z.string().max(200), z.number(), z.boolean()]).nullable().optional(),
  options: z.array(optionValueSchema).max(50).optional(),
  booleanPrice: z.object({ pricePerUnit: minor, pricePerOrder: minor }).partial().optional(),
  numberConfig: z.object({ min: z.number(), max: z.number(), pricePerUnitPerStep: minor }).partial().optional(),
  textConfig: z.object({ maxLength: z.number().int().min(1).max(2000) }).partial().optional(),
  sortOrder: z.number().int().optional(),
};

export const createAttributeSchema = z.object(attributeFields);
export const updateAttributeSchema = z
  .object({ ...attributeFields, key: attributeFields.key.optional(), label: attributeFields.label.optional(), type: attributeFields.type.optional() })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

/* ------------------------------------------------------------- templates */

export const templateListQuery = z.object({
  product: z.string().trim().max(120).optional(),
  all: boolQuery,
});

/** Element payloads are checked structurally here and then against the mongoose DesignElement schema. */
const elementInput = z
  .object({ id: z.string().trim().min(1).max(64), type: z.enum(['text', 'image', 'shape']) })
  .passthrough();

const templateFields = {
  name: shortText(120).min(2),
  product: objectId,
  description: shortText(500).optional(),
  widthMm: z.number().positive().max(5000),
  heightMm: z.number().positive().max(5000),
  background: hexColor.optional(),
  elements: z.array(elementInput).max(200),
  thumbnail: shortText(500).optional(),
  tags: z.array(shortText(40).min(1)).max(20).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
};

export const createTemplateSchema = z.object({ ...templateFields, elements: templateFields.elements.default([]) });
export const updateTemplateSchema = z
  .object({
    ...templateFields,
    name: templateFields.name.optional(),
    product: templateFields.product.optional(),
    widthMm: templateFields.widthMm.optional(),
    heightMm: templateFields.heightMm.optional(),
    elements: templateFields.elements.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const galleryQuery = z.object({ category: z.string().trim().max(80).optional() });

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CreateAttributeInput = z.infer<typeof createAttributeSchema>;
export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;
