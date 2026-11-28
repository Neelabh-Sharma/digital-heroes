import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Product-specific configurable options (e.g. trophy engraving plate, stamp ink colour,
 * laser-cut thickness, race-number safety-pin holes). Each option value carries price deltas.
 */
const optionValueSchema = new Schema(
  {
    value: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    pricePerUnit: { type: Number, default: 0 }, // minor units per unit
    pricePerOrder: { type: Number, default: 0 }, // minor units once per line
    priceMultiplier: { type: Number, default: 1 }, // scales base unit price
  },
  { _id: false },
);

const productAttributeSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    key: { type: String, required: true, trim: true, match: /^[a-zA-Z][a-zA-Z0-9_]*$/ },
    label: { type: String, required: true, trim: true },
    type: { type: String, enum: ['select', 'boolean', 'number', 'text'], required: true },
    helpText: String,
    required: { type: Boolean, default: false },
    defaultValue: Schema.Types.Mixed,
    options: { type: [optionValueSchema], default: [] },
    /** boolean type: price when true */
    booleanPrice: {
      pricePerUnit: { type: Number, default: 0 },
      pricePerOrder: { type: Number, default: 0 },
    },
    /** number type: bounds and price per unit per step (e.g. per engraving line). */
    numberConfig: {
      min: Number,
      max: Number,
      pricePerUnitPerStep: { type: Number, default: 0 },
    },
    textConfig: { maxLength: { type: Number, default: 120 } },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);
productAttributeSchema.index({ product: 1, key: 1 }, { unique: true });

export type IProductAttribute = InferSchemaType<typeof productAttributeSchema> & { _id: Types.ObjectId };
export const ProductAttribute = model('ProductAttribute', productAttributeSchema);
