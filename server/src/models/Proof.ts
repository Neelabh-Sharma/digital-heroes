import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Proof container - one per order item. Holds pointers to the latest and the approved version.
 * Versions themselves live in ProofVersion (immutable).
 */
export const PROOF_STATUSES = ['draft', 'awaiting_customer', 'changes_requested', 'approved'] as const;

const proofSchema = new Schema(
  {
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    orderItem: { type: Schema.Types.ObjectId, ref: 'OrderItem', required: true, unique: true },
    customer: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: PROOF_STATUSES, default: 'draft', index: true },
    currentVersion: { type: Number, default: 0 },
    latestVersion: { type: Schema.Types.ObjectId, ref: 'ProofVersion' },
    approvedVersion: { type: Schema.Types.ObjectId, ref: 'ProofVersion' },
  },
  { timestamps: true },
);

export type IProof = InferSchemaType<typeof proofSchema> & { _id: Types.ObjectId };
export const Proof = model('Proof', proofSchema);
