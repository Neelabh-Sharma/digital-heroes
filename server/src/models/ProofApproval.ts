import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Approval log: who approved which proof version, when, from where, and against which checksum.
 * One approval per version (unique). Reorders record a carried-forward approval that points to
 * the original customer approval instead of inventing a new one.
 */
const proofApprovalSchema = new Schema(
  {
    proofVersion: { type: Schema.Types.ObjectId, ref: 'ProofVersion', required: true, unique: true },
    proof: { type: Schema.Types.ObjectId, ref: 'Proof', required: true, index: true },
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    version: { type: Number, required: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    approvedByName: String,
    approvedByEmail: String,
    approvedAt: { type: Date, default: Date.now },
    method: { type: String, enum: ['customer', 'reorder_carryover'], default: 'customer' },
    carriedFrom: { type: Schema.Types.ObjectId, ref: 'ProofApproval' },
    checksum: { type: String, required: true },
    statement: { type: String, default: 'I approve this proof for production.' },
    ip: String,
    userAgent: String,
  },
  { timestamps: true },
);

export type IProofApproval = InferSchemaType<typeof proofApprovalSchema> & { _id: Types.ObjectId };
export const ProofApproval = model('ProofApproval', proofApprovalSchema);
