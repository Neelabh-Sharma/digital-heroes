import { Schema, model, InferSchemaType, Types } from 'mongoose';
import { designElementSchema } from './DesignElement';

/**
 * Admin-managed starting layouts. Templates for variable-data products declare
 * {{placeholder}} tokens (e.g. {{bib}}, {{name}}) which CSV columns map onto.
 */
const productTemplateSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    description: { type: String, trim: true, maxlength: 500 },
    widthMm: { type: Number, required: true },
    heightMm: { type: Number, required: true },
    background: { type: String, default: '#ffffff' },
    elements: { type: [designElementSchema], default: [] },
    placeholders: { type: [String], default: [] },
    thumbnail: String,
    tags: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export type IProductTemplate = InferSchemaType<typeof productTemplateSchema> & { _id: Types.ObjectId };
export const ProductTemplate = model('ProductTemplate', productTemplateSchema);
