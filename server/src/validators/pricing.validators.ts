/** Zod schemas for the pricing API (quotes and configurable pricing rules). */
import { z } from 'zod';
import { allOptional, objectId } from './catalog.validators';

/** Body of POST /pricing/quote. Unknown keys (e.g. client-computed totals) are stripped and ignored. */
export const quoteSchema = z.object({
  productId: objectId,
  widthMm: z.coerce.number().positive().max(10000),
  heightMm: z.coerce.number().positive().max(10000),
  quantity: z.coerce.number().int('Quantity must be a whole number').positive().max(10_000_000),
  materialId: objectId.optional(),
  finishId: objectId.optional(),
  options: z.record(z.string().max(40), z.union([z.string().max(2000), z.number(), z.boolean()])).optional(),
});

export const rulesQuery = z.object({ product: objectId.optional() });

const tierSchema = z.object({
  minQty: z.number().int().min(1),
  maxQty: z.number().int().min(1).nullable().optional(),
  percent: z.number().min(0).max(90),
});

const ruleFields = {
  name: z.string().trim().min(2).max(120),
  type: z.enum(['volume_discount', 'tax']),
  scope: z.enum(['global', 'category', 'product']),
  category: objectId.nullable(),
  product: objectId.nullable(),
  tiers: z.array(tierSchema).max(20),
  taxRate: z.number().min(0).max(1),
  taxLabel: z.string().trim().min(1).max(40),
  priority: z.number().int().min(-1000).max(1000),
  isActive: z.boolean(),
};

export interface RuleShape {
  type?: 'volume_discount' | 'tax';
  scope?: 'global' | 'category' | 'product';
  category?: string | null;
  product?: string | null;
  tiers?: { minQty: number; maxQty?: number | null; percent: number }[];
  taxRate?: number | null;
}

/**
 * Cross-field rule checks, run on create and on the merged document after PATCH:
 * scope targets present, tax rules carry a rate, tiers ascending / non-overlapping,
 * and only the last tier may be open-ended.
 */
export function ruleIssues(r: RuleShape): { path: string; message: string }[] {
  const issues: { path: string; message: string }[] = [];
  if (r.scope === 'category' && !r.category) issues.push({ path: 'category', message: 'Category-scoped rules need a category' });
  if (r.scope === 'product' && !r.product) issues.push({ path: 'product', message: 'Product-scoped rules need a product' });
  if (r.type === 'tax' && (r.taxRate === undefined || r.taxRate === null)) issues.push({ path: 'taxRate', message: 'Tax rules need a taxRate (0-1)' });
  if (r.type === 'volume_discount') {
    const tiers = r.tiers ?? [];
    if (!tiers.length) issues.push({ path: 'tiers', message: 'Add at least one discount tier' });
    tiers.forEach((t, i) => {
      if (t.maxQty != null && t.maxQty < t.minQty) issues.push({ path: `tiers.${i}.maxQty`, message: 'maxQty must be >= minQty' });
      if (i > 0) {
        const prev = tiers[i - 1];
        if (prev.maxQty == null) issues.push({ path: `tiers.${i - 1}.maxQty`, message: 'Only the last tier may be open-ended' });
        else if (t.minQty <= prev.maxQty) issues.push({ path: `tiers.${i}.minQty`, message: 'Tiers must be ascending and must not overlap' });
      }
    });
  }
  return issues;
}

export const createRuleSchema = z
  .object({
    ...ruleFields,
    scope: ruleFields.scope.default('global'),
    category: ruleFields.category.optional(),
    product: ruleFields.product.optional(),
    tiers: ruleFields.tiers.optional(),
    taxRate: ruleFields.taxRate.optional(),
    taxLabel: ruleFields.taxLabel.optional(),
    priority: ruleFields.priority.optional(),
    isActive: ruleFields.isActive.optional(),
  })
  .superRefine((v, ctx) => {
    for (const i of ruleIssues(v)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: i.path.split('.'), message: i.message });
  });

export const updateRuleSchema = z
  .object(allOptional(ruleFields))
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export type CreateRuleInput = z.infer<typeof createRuleSchema>;
export type UpdateRuleInput = z.infer<typeof updateRuleSchema>;
export type QuoteBody = z.infer<typeof quoteSchema>;
