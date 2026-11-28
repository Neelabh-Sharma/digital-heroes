import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Parameter-driven product: ONE document models every size / material / finish / quantity
 * combination. Prices are computed by the pricing service, never stored per SKU.
 */
const productSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z0-9-]+$/ },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: Schema.Types.ObjectId, ref: 'ProductCategory', required: true, index: true },
    summary: { type: String, trim: true, maxlength: 300 },
    description: { type: String, trim: true, maxlength: 5000 },
    highlights: { type: [String], default: [] },
    images: { type: [String], default: [] },
    tags: { type: [String], default: [] },
    pricing: {
      /** minor units per unit regardless of size */
      baseUnitPrice: { type: Number, required: true, min: 0 },
      /** minor units per cm2 per unit (may be fractional) */
      ratePerSqCm: { type: Number, default: 0, min: 0 },
      /** one-off minor units per order line (plates, set-up, cutter path) */
      setupFee: { type: Number, default: 0, min: 0 },
      /** floor for the computed base unit price */
      minUnitPrice: { type: Number, default: 0, min: 0 },
    },
    dimensions: {
      minWidthMm: { type: Number, required: true, min: 5 },
      maxWidthMm: { type: Number, required: true },
      minHeightMm: { type: Number, required: true, min: 5 },
      maxHeightMm: { type: Number, required: true },
      stepMm: { type: Number, default: 1, min: 0.5 },
      defaultWidthMm: { type: Number, required: true },
      defaultHeightMm: { type: Number, required: true },
      presets: {
        type: [{ label: String, widthMm: Number, heightMm: Number, _id: false }],
        default: [],
      },
    },
    quantity: {
      min: { type: Number, default: 1, min: 1 },
      max: { type: Number, default: 10000 },
      step: { type: Number, default: 1, min: 1 },
      default: { type: Number, default: 50 },
    },
    materials: [{ type: Schema.Types.ObjectId, ref: 'Material' }],
    finishes: [{ type: Schema.Types.ObjectId, ref: 'Material' }],
    print: {
      bleedMm: { type: Number, default: 2, min: 0, max: 20 },
      safeMm: { type: Number, default: 3, min: 0, max: 30 },
      dpi: { type: Number, default: 300, min: 72, max: 1200 },
      shape: { type: String, enum: ['rect', 'rounded', 'circle'], default: 'rect' },
      cornerRadiusMm: { type: Number, default: 0, min: 0 },
      /** Allowed designer fonts for this product (empty = all supported fonts). */
      allowedFonts: { type: [String], default: [] },
      minFontSizePt: { type: Number, default: 6 },
      maxFontSizePt: { type: Number, default: 200 },
    },
    supportsDesigner: { type: Boolean, default: true },
    supportsUpload: { type: Boolean, default: true },
    supportsVariableData: { type: Boolean, default: false },
    leadTimeDays: { type: Number, default: 5 },
    isActive: { type: Boolean, default: true, index: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);
productSchema.index({ name: 'text', summary: 'text', tags: 'text' });

export type IProduct = InferSchemaType<typeof productSchema> & { _id: Types.ObjectId };
export const Product = model('Product', productSchema);
