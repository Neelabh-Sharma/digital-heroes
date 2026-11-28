import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Accounting-ready invoice. Line shape mirrors Xero's invoice import
 * (Description, Quantity, UnitAmount, AccountCode, TaxType) so a future
 * Xero API integration can post these records without reshaping.
 */
const invoiceLineSchema = new Schema(
  {
    description: { type: String, required: true },
    quantity: { type: Number, required: true },
    unitAmount: { type: Number, required: true }, // minor, ex tax, after discount
    discountAmount: { type: Number, default: 0 },
    lineAmount: { type: Number, required: true }, // minor, ex tax
    taxAmount: { type: Number, required: true },
    accountCode: { type: String, default: '200' },
    taxType: { type: String, default: 'OUTPUT' },
    itemCode: String,
  },
  { _id: false },
);

const invoiceSchema = new Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true },
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    customer: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    issuedAt: { type: Date, default: Date.now },
    dueAt: Date,
    status: { type: String, enum: ['draft', 'paid', 'void'], default: 'paid' },
    currency: { type: String, required: true },
    lines: { type: [invoiceLineSchema], default: [] },
    subtotal: { type: Number, required: true },
    discount: { type: Number, required: true },
    tax: { type: Number, required: true },
    total: { type: Number, required: true },
    taxRate: Number,
    taxLabel: String,
    billingDetails: { type: Schema.Types.Mixed },
    pdf: { bucket: String, key: String },
    /** Placeholder for the Xero InvoiceID once the integration is switched on. */
    externalRefs: { xeroInvoiceId: String },
  },
  { timestamps: true },
);

export type IInvoice = InferSchemaType<typeof invoiceSchema> & { _id: Types.ObjectId };
export const Invoice = model('Invoice', invoiceSchema);
