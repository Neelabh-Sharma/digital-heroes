import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * One configured line on an order. Captures an immutable snapshot of the product,
 * configuration, server-computed price breakdown and artwork at order time.
 */
export const PROOF_STATES = ['none', 'pending', 'approved', 'changes_requested'] as const;

const orderItemSchema = new Schema(
  {
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    customer: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    lineNumber: { type: Number, required: true },
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productSnapshot: {
      name: String,
      slug: String,
      categorySlug: String,
      categoryName: String,
      bleedMm: Number,
      safeMm: Number,
      dpi: Number,
      shape: String,
      cornerRadiusMm: Number,
    },
    configuration: {
      widthMm: { type: Number, required: true },
      heightMm: { type: Number, required: true },
      quantity: { type: Number, required: true, min: 1 },
      material: { type: Schema.Types.ObjectId, ref: 'Material' },
      materialName: String,
      finish: { type: Schema.Types.ObjectId, ref: 'Material' },
      finishName: String,
      options: { type: Schema.Types.Mixed, default: {} },
      optionLabels: { type: Schema.Types.Mixed, default: {} },
    },
    /** Full server-side breakdown from pricing.service (minor units). */
    pricing: { type: Schema.Types.Mixed, required: true },
    lineTotal: { type: Number, required: true }, // net (ex tax) for the line
    artworkSource: { type: String, enum: ['designer', 'upload', 'none'], default: 'none' },
    design: { type: Schema.Types.ObjectId, ref: 'Design' },
    /** Snapshot of the design at order time (elements, sizes). */
    designSnapshot: { type: Schema.Types.Mixed },
    artworkFiles: [{ type: Schema.Types.ObjectId, ref: 'ArtworkFile' }],
    csvJob: { type: Schema.Types.ObjectId, ref: 'CSVJob' },
    proof: { type: Schema.Types.ObjectId, ref: 'Proof' },
    proofState: { type: String, enum: PROOF_STATES, default: 'none', index: true },
    approvedProofVersion: { type: Schema.Types.ObjectId, ref: 'ProofVersion' },
    productionFilesGeneratedAt: Date,
    /** For reorders: the item this line was cloned from. */
    reorderOfItem: { type: Schema.Types.ObjectId, ref: 'OrderItem' },
  },
  { timestamps: true },
);
orderItemSchema.index({ order: 1, lineNumber: 1 }, { unique: true });

export type IOrderItem = InferSchemaType<typeof orderItemSchema> & { _id: Types.ObjectId };
export const OrderItem = model('OrderItem', orderItemSchema);
