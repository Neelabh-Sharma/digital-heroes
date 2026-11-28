import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Configurable pricing rules.
 *  - volume_discount: quantity tiers (percent off the per-unit portion, not the setup fee)
 *  - tax: tax rate + label (prices are computed ex-tax, tax is added; UI shows tax-inclusive totals)
 * Discount scope resolution: product > category > global (highest priority wins within a scope).
 */
const tierSchema = new Schema(
  {
    minQty: { type: Number, required: true, min: 1 },
    maxQty: { type: Number },
    percent: { type: Number, required: true, min: 0, max: 90 },
  },
  { _id: false },
);

const pricingRuleSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: ['volume_discount', 'tax'], required: true, index: true },
    scope: { type: String, enum: ['global', 'category', 'product'], default: 'global' },
    category: { type: Schema.Types.ObjectId, ref: 'ProductCategory' },
    product: { type: Schema.Types.ObjectId, ref: 'Product' },
    tiers: { type: [tierSchema], default: [] },
    taxRate: { type: Number, min: 0, max: 1 },
    taxLabel: { type: String, default: 'GST' },
    priority: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
pricingRuleSchema.index({ type: 1, scope: 1, isActive: 1 });

export type IPricingRule = InferSchemaType<typeof pricingRuleSchema> & { _id: Types.ObjectId };
export const PricingRule = model('PricingRule', pricingRuleSchema);
