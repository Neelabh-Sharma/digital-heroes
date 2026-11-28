import { Schema, model, InferSchemaType, Types } from 'mongoose';
import { designElementSchema } from './DesignElement';

/**
 * A customer's saved design. Mutable while in draft; the version counter increments on every save.
 * Orders and proofs take immutable snapshots, so editing a saved design never alters an approved proof.
 */
const designSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    template: { type: Schema.Types.ObjectId, ref: 'ProductTemplate' },
    name: { type: String, required: true, trim: true, maxlength: 120, default: 'Untitled design' },
    widthMm: { type: Number, required: true, min: 5 },
    heightMm: { type: Number, required: true, min: 5 },
    bleedMm: { type: Number, required: true, min: 0 },
    safeMm: { type: Number, required: true, min: 0 },
    background: { type: String, default: '#ffffff', maxlength: 30 },
    elements: { type: [designElementSchema], default: [] },
    /** {{tokens}} found in text elements, maintained on save */
    placeholders: { type: [String], default: [] },
    /** Last configuration used with this design (for one-click reorder / re-open). */
    configuration: { type: Schema.Types.Mixed },
    thumbnail: {
      bucket: String,
      key: String,
    },
    version: { type: Number, default: 1 },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true },
);
designSchema.index({ owner: 1, updatedAt: -1 });

export type IDesign = InferSchemaType<typeof designSchema> & { _id: Types.ObjectId };
export const Design = model('Design', designSchema);
