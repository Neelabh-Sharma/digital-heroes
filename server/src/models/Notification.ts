import { Schema, model, InferSchemaType, Types } from 'mongoose';

export const NOTIFICATION_TYPES = [
  'order_created',
  'payment_received',
  'proof_ready',
  'proof_approved',
  'proof_changes_requested',
  'status_changed',
  'order_completed',
  'csv_job_completed',
  'password_reset',
  'welcome',
  'system',
] as const;

/** In-app notification; the same event is emailed when SMTP is configured and the user opted in. */
const notificationSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, maxlength: 200 },
    message: { type: String, required: true, maxlength: 2000 },
    link: String,
    meta: { type: Schema.Types.Mixed },
    readAt: Date,
    email: {
      status: { type: String, enum: ['skipped', 'sent', 'failed', 'logged'], default: 'skipped' },
      sentAt: Date,
      error: String,
    },
  },
  { timestamps: true },
);
notificationSchema.index({ user: 1, createdAt: -1 });

export type INotification = InferSchemaType<typeof notificationSchema> & { _id: Types.ObjectId };
export const Notification = model('Notification', notificationSchema);
