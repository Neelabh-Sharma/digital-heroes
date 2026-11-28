import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * A generated, print-ready output tied to an order item AND the exact approved proof version
 * it was rendered from. Stored in the private `production` bucket under orders/<OrderNumber>/.
 * Never exposed to customers; downloads require admin role + approved proof.
 */
export const PRODUCTION_FILE_KINDS = ['print_pdf', 'print_png', 'vdp_zip', 'vdp_pdf', 'job_ticket'] as const;

const productionFileSchema = new Schema(
  {
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    orderItem: { type: Schema.Types.ObjectId, ref: 'OrderItem', required: true, index: true },
    proofVersion: { type: Schema.Types.ObjectId, ref: 'ProofVersion', required: true },
    kind: { type: String, enum: PRODUCTION_FILE_KINDS, required: true },
    fileName: { type: String, required: true },
    storage: {
      bucket: { type: String, required: true },
      key: { type: String, required: true },
    },
    contentType: String,
    sizeBytes: Number,
    checksum: String,
    dpi: Number,
    bleedMm: Number,
    widthMm: Number,
    heightMm: Number,
    pageCount: Number,
    notes: String,
    generatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    generatedAt: { type: Date, default: Date.now },
    downloadCount: { type: Number, default: 0 },
    lastDownloadedAt: Date,
    lastDownloadedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

export type IProductionFile = InferSchemaType<typeof productionFileSchema> & { _id: Types.ObjectId };
export const ProductionFile = model('ProductionFile', productionFileSchema);
