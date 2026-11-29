import type { Request, Response } from 'express';
import { PricingRule, Product, ProductCategory } from '../models';
import { getActiveTax, loadActiveRules, quote, resolveDiscountTiers } from '../services/pricing.service';
import { audit } from '../services/audit.service';
import { ApiError } from '../utils/ApiError';
import { created, ok } from '../utils/response';
import { ruleIssues, type QuoteBody } from '../validators/pricing.validators';

/** POST /pricing/quote - the body is re-validated and priced entirely server-side. */
export async function createQuote(req: Request, res: Response) {
  const body = req.valid.body as QuoteBody;
  return ok(res, await quote(body));
}

/**
 * GET /pricing/rules - discount tiers + tax that apply (globally, or to ?product=).
 * Admins additionally receive every rule document (including inactive ones) for editing.
 */
export async function listRules(req: Request, res: Response) {
  const productId = req.valid.query?.product as string | undefined;
  const product = productId ? await Product.findById(productId).select('_id category').lean() : null;
  if (productId && !product) throw ApiError.notFound('Product');
  const active = await loadActiveRules();
  const [discountTiers, tax] = await Promise.all([resolveDiscountTiers(product, active), getActiveTax(product, active)]);
  const rules =
    req.user?.role === 'admin'
      ? await PricingRule.find().sort({ type: 1, scope: 1, priority: -1 }).lean()
      : [...active.discounts, ...active.taxes];
  return ok(res, { discountTiers, tax, rules });
}

async function assertTargetsExist(body: { product?: string | null; category?: string | null }) {
  if (body.product && !(await Product.exists({ _id: body.product }))) throw ApiError.validation('Invalid pricing rule', [{ path: 'product', message: 'Product not found' }]);
  if (body.category && !(await ProductCategory.exists({ _id: body.category })))
    throw ApiError.validation('Invalid pricing rule', [{ path: 'category', message: 'Category not found' }]);
}

export async function createRule(req: Request, res: Response) {
  await assertTargetsExist(req.valid.body);
  const rule = await PricingRule.create(req.valid.body);
  await audit({ actor: req.user, action: 'pricing_rule.create', entityType: 'PricingRule', entityId: rule._id, summary: `Created ${rule.type} rule "${rule.name}"`, req });
  return created(res, rule.toObject());
}

export async function updateRule(req: Request, res: Response) {
  const rule = await PricingRule.findById(req.valid.params.id);
  if (!rule) throw ApiError.notFound('Pricing rule');
  const before = rule.toObject();
  rule.set(req.valid.body);
  const merged = rule.toObject();
  const issues = ruleIssues({
    type: merged.type,
    scope: merged.scope ?? 'global',
    category: merged.category ? String(merged.category) : null,
    product: merged.product ? String(merged.product) : null,
    tiers: merged.tiers,
    taxRate: merged.taxRate,
  });
  if (issues.length) throw ApiError.validation('Invalid pricing rule', issues);
  await assertTargetsExist(req.valid.body);
  await rule.save();
  await audit({
    actor: req.user,
    action: 'pricing_rule.update',
    entityType: 'PricingRule',
    entityId: rule._id,
    summary: `Updated ${rule.type} rule "${rule.name}"`,
    meta: { before: { tiers: before.tiers, taxRate: before.taxRate, isActive: before.isActive }, fields: Object.keys(req.valid.body) },
    req,
  });
  return ok(res, rule.toObject());
}

export async function deleteRule(req: Request, res: Response) {
  const rule = await PricingRule.findByIdAndDelete(req.valid.params.id).lean();
  if (!rule) throw ApiError.notFound('Pricing rule');
  await audit({ actor: req.user, action: 'pricing_rule.delete', entityType: 'PricingRule', entityId: rule._id, summary: `Deleted ${rule.type} rule "${rule.name}"`, req });
  return ok(res, { deleted: true, id: String(rule._id) });
}
