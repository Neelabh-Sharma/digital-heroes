import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Comments and change requests on a specific proof version.
 * kind = change_request moves the proof back to ARTWORK; kind = comment is discussion only.
 */
const proofChangeRequestSchema = new Schema(
  {
    proofVersion: { type: Schema.Types.ObjectId, ref: 'ProofVersion', required: true, index: true },
    proof: { type: Schema.Types.ObjectId, ref: 'Proof', required: true, index: true },
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    version: { type: Number, required: true },
    kind: { type: String, enum: ['change_request', 'comment'], default: 'change_request' },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorRole: { type: String, enum: ['customer', 'admin'], required: true },
    authorName: String,
    message: { type: String, required: true, trim: true, minlength: 1, maxlength: 4000 },
    status: { type: String, enum: ['open', 'resolved'], default: 'open' },
    resolvedByVersion: { type: Schema.Types.ObjectId, ref: 'ProofVersion' },
    resolvedAt: Date,
  },
  { timestamps: true },
);

export type IProofChangeRequest = InferSchemaType<typeof proofChangeRequestSchema> & { _id: Types.ObjectId };
export const ProofChangeRequest = model('ProofChangeRequest', proofChangeRequestSchema);
