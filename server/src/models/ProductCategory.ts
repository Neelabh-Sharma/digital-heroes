import { Schema, model, InferSchemaType, Types } from 'mongoose';

/** A product division (Labels & Stickers, Race Numbers, ...). New divisions are data, not code. */
const productCategorySchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z0-9-]+$/ },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    tagline: { type: String, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 2000 },
    image: { type: String, trim: true },
    accent: { type: String, default: '#C8642D' },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    /** Production defaults inherited by products in this division. */
    printDefaults: {
      bleedMm: { type: Number, default: 2, min: 0, max: 20 },
      safeMm: { type: Number, default: 3, min: 0, max: 30 },
      dpi: { type: Number, default: 300, min: 72, max: 1200 },
    },
  },
  { timestamps: true },
);

export type IProductCategory = InferSchemaType<typeof productCategorySchema> & { _id: Types.ObjectId };
export const ProductCategory = model('ProductCategory', productCategorySchema);
