import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Substrates and finishes share one collection (kind = substrate | finish).
 * Surcharges (all per unit):
 *   priceMultiplier - scales the base unit price (1.0 = no change)
 *   pricePerSqCm    - extra minor units per cm2
 *   pricePerUnit    - flat extra minor units
 */
const materialSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    kind: { type: String, enum: ['substrate', 'finish'], required: true, index: true },
    description: { type: String, trim: true, maxlength: 500 },
    swatch: { type: String, default: '#e7e2d8' },
    thicknessMm: { type: Number, min: 0 },
    priceMultiplier: { type: Number, default: 1, min: 0.1, max: 20 },
    pricePerSqCm: { type: Number, default: 0, min: 0 },
    pricePerUnit: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export type IMaterial = InferSchemaType<typeof materialSchema> & { _id: Types.ObjectId };
export const Material = model('Material', materialSchema);
