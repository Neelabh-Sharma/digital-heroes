import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Immutable proof revision (v1, v2, ...).
 *
 * Once written, the artwork snapshot, files, checksum and authorship can never change.
 * Only the decision fields may move forward:
 *   pending -> approved | changes_requested | superseded
 *   approved -> (stays approved; may be flagged supersededBy by an explicit admin revision)
 * This is enforced by the pre-save / pre-update hooks below, so no code path can silently
 * overwrite what a customer approved.
 */
export const PROOF_VERSION_STATUSES = ['pending', 'approved', 'changes_requested', 'superseded'] as const;

const IMMUTABLE_PATHS = [
  'proof',
  'order',
  'orderItem',
  'version',
  'source',
  'designSnapshot',
  'artworkFiles',
  'csvJob',
  'files',
  'checksum',
  'createdBy',
  'createdByRole',
  'notes',
];

const proofVersionSchema = new Schema(
  {
    proof: { type: Schema.Types.ObjectId, ref: 'Proof', required: true, index: true },
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    orderItem: { type: Schema.Types.ObjectId, ref: 'OrderItem', required: true },
    version: { type: Number, required: true, min: 1 },
    source: { type: String, enum: ['designer', 'upload', 'csv'], required: true },
    designSnapshot: { type: Schema.Types.Mixed },
    artworkFiles: [{ type: Schema.Types.ObjectId, ref: 'ArtworkFile' }],
    csvJob: { type: Schema.Types.ObjectId, ref: 'CSVJob' },
    files: {
      previewPng: { bucket: String, key: String },
      proofPdf: { bucket: String, key: String },
    },
    /** sha256 of the snapshot + artwork checksums: proves what was approved. */
    checksum: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    /** Who issued it: admin, customer (artwork revision) or system (auto-issue after payment). */
    createdByRole: { type: String, enum: ['admin', 'customer', 'system'], default: 'admin' },
    notes: { type: String, maxlength: 2000 },
    status: { type: String, enum: PROOF_VERSION_STATUSES, default: 'pending', index: true },
    decidedAt: Date,
    supersededBy: { type: Schema.Types.ObjectId, ref: 'ProofVersion' },
    supersededAt: Date,
    supersedeReason: String,
  },
  { timestamps: true },
);
proofVersionSchema.index({ proof: 1, version: 1 }, { unique: true });

proofVersionSchema.pre('save', async function (next) {
  if (this.isNew) return next();
  const changed = IMMUTABLE_PATHS.filter((p) => this.isModified(p));
  if (changed.length) return next(new Error(`ProofVersion is immutable; attempted to modify: ${changed.join(', ')}`));
  if (this.isModified('status')) {
    const prev = await ProofVersion.findById(this._id).select('status').lean();
    if (prev && prev.status !== 'pending') {
      return next(new Error(`ProofVersion v${this.version} already decided (${prev.status}); status cannot change`));
    }
  }
  if (this.isModified('supersededBy')) {
    const prev = await ProofVersion.findById(this._id).select('supersededBy').lean();
    if (prev?.supersededBy) return next(new Error('ProofVersion supersededBy is write-once'));
  }
  next();
});

function blockImmutableUpdate(this: { getUpdate: () => Record<string, unknown> | null }, next: (err?: Error) => void) {
  const update = this.getUpdate() ?? {};
  const flat = { ...(update as Record<string, unknown>), ...((update.$set as Record<string, unknown>) ?? {}) };
  const touched = Object.keys(flat).filter((k) => IMMUTABLE_PATHS.some((p) => k === p || k.startsWith(`${p}.`)));
  if (touched.length) return next(new Error(`ProofVersion is immutable; attempted to modify: ${touched.join(', ')}`));
  next();
}
proofVersionSchema.pre('findOneAndUpdate', blockImmutableUpdate);
proofVersionSchema.pre('updateOne', blockImmutableUpdate);
proofVersionSchema.pre('updateMany', blockImmutableUpdate);
proofVersionSchema.pre('deleteOne', function (next) {
  next(new Error('ProofVersion records cannot be deleted'));
});
proofVersionSchema.pre('deleteMany', function (next) {
  next(new Error('ProofVersion records cannot be deleted'));
});

export type IProofVersion = InferSchemaType<typeof proofVersionSchema> & { _id: Types.ObjectId };
export const ProofVersion = model('ProofVersion', proofVersionSchema);
