import { Schema, model, InferSchemaType, Types } from 'mongoose';

/** Stripe payment record. One Checkout Session per payment attempt. */
const paymentSchema = new Schema(
  {
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    customer: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    provider: { type: String, enum: ['stripe'], default: 'stripe' },
    stripeCheckoutSessionId: { type: String, required: true, unique: true },
    stripePaymentIntentId: { type: String, index: true },
    amount: { type: Number, required: true }, // minor units, server-computed
    currency: { type: String, required: true },
    status: { type: String, enum: ['created', 'paid', 'failed', 'expired', 'refunded'], default: 'created', index: true },
    paidAt: Date,
    failureReason: String,
    /** Stripe event ids applied to this payment (audit trail). */
    eventIds: { type: [String], default: [] },
  },
  { timestamps: true },
);

export type IPayment = InferSchemaType<typeof paymentSchema> & { _id: Types.ObjectId };
export const Payment = model('Payment', paymentSchema);

/**
 * Webhook idempotency: every Stripe event id is recorded once (unique index).
 * A duplicate delivery hits the unique constraint and is acknowledged without re-processing.
 */
const webhookEventSchema = new Schema(
  {
    eventId: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    status: { type: String, enum: ['processing', 'processed', 'failed'], default: 'processing' },
    error: String,
    processedAt: Date,
  },
  { timestamps: true },
);
export const WebhookEvent = model('WebhookEvent', webhookEventSchema);
