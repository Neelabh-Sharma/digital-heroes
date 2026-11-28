import { Schema, model, InferSchemaType, Types } from 'mongoose';

/** Append-only audit trail for security- and production-relevant actions. */
const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    actorRole: { type: String, enum: ['visitor', 'customer', 'admin', 'system'], default: 'system' },
    action: { type: String, required: true, index: true }, // e.g. order.status_changed, proof.approved
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.ObjectId, index: true },
    summary: String,
    meta: { type: Schema.Types.Mixed },
    ip: String,
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function (next) {
  next(new Error('AuditLog is append-only'));
});

export type IAuditLog = InferSchemaType<typeof auditLogSchema> & { _id: Types.ObjectId };
export const AuditLog = model('AuditLog', auditLogSchema);
