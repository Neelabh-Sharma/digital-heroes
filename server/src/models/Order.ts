import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Production pipeline (PRD section 11):
 *   QUOTE -> ORDER -> ARTWORK -> PROOF -> PRODUCTION -> COMPLETED
 *   QUOTE    : order created at checkout, awaiting payment
 *   ORDER    : payment confirmed by Stripe webhook (never by a client redirect)
 *   ARTWORK  : artwork being prepared / revised
 *   PROOF    : proof issued, awaiting customer approval
 *   PRODUCTION: every item has an approved proof; print files generated & unlocked
 *   COMPLETED: dispatched / collected. Completed orders can then be archived.
 * CANCELLED is a terminal side-state. Transitions are enforced in services/pipeline.service.ts.
 */
export const ORDER_STATUSES = ['QUOTE', 'ORDER', 'ARTWORK', 'PROOF', 'PRODUCTION', 'COMPLETED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const PAYMENT_STATUSES = ['unpaid', 'pending', 'paid', 'failed', 'refunded'] as const;

const statusHistorySchema = new Schema(
  {
    from: { type: String, enum: [...ORDER_STATUSES, null] },
    to: { type: String, enum: ORDER_STATUSES, required: true },
    by: { type: Schema.Types.ObjectId, ref: 'User' },
    byRole: { type: String, enum: ['customer', 'admin', 'system'] },
    note: { type: String, maxlength: 500 },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const orderSchema = new Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    customer: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ORDER_STATUSES, default: 'QUOTE', index: true },
    statusHistory: { type: [statusHistorySchema], default: [] },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'unpaid', index: true },
    currency: { type: String, default: 'inr' },
    totals: {
      subtotal: { type: Number, required: true }, // before discount, ex tax (minor)
      discount: { type: Number, required: true },
      net: { type: Number, required: true }, // subtotal - discount
      tax: { type: Number, required: true },
      total: { type: Number, required: true }, // net + tax
      taxRate: { type: Number, required: true },
      taxLabel: { type: String, default: 'GST' },
    },
    itemCount: { type: Number, default: 0 },
    /** Denormalised for fast admin filtering by product family. */
    categorySlugs: { type: [String], default: [], index: true },
    customerDetails: {
      name: String,
      email: String,
      phone: String,
      company: String,
      address: {
        line1: String,
        line2: String,
        city: String,
        state: String,
        postalCode: String,
        country: String,
      },
    },
    notes: { type: String, maxlength: 2000 },
    reorderOf: { type: Schema.Types.ObjectId, ref: 'Order' },
    stripeCheckoutSessionId: { type: String, index: true },
    /** true when every item has an approved proof -> production files unlocked */
    productionReady: { type: Boolean, default: false, index: true },
    paidAt: Date,
    completedAt: Date,
    archivedAt: { type: Date, index: true },
    cancelledAt: Date,
  },
  { timestamps: true },
);
orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ orderNumber: 'text', 'customerDetails.name': 'text', 'customerDetails.email': 'text' });

export type IOrder = InferSchemaType<typeof orderSchema> & { _id: Types.ObjectId };
export const Order = model('Order', orderSchema);
