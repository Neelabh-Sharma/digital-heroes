import { Schema, model, InferSchemaType, Types } from 'mongoose';

/**
 * Variable-data (CSV merge) job. Lifecycle:
 *   uploaded -> mapped/validated -> queued -> processing -> completed | failed
 * Processing runs on the Express server (jobs/csvWorker.ts), one artwork per valid row,
 * bundled into a ZIP (plus a combined multi-page PDF and a validation report).
 */
export const CSV_JOB_STATUSES = ['uploaded', 'validated', 'queued', 'processing', 'completed', 'failed'] as const;

const csvJobSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    design: { type: Schema.Types.ObjectId, ref: 'Design' },
    template: { type: Schema.Types.ObjectId, ref: 'ProductTemplate' },
    product: { type: Schema.Types.ObjectId, ref: 'Product' },
    order: { type: Schema.Types.ObjectId, ref: 'Order', index: true },
    orderItem: { type: Schema.Types.ObjectId, ref: 'OrderItem' },
    sourceFile: { type: Schema.Types.ObjectId, ref: 'ArtworkFile', required: true },
    originalName: String,
    status: { type: String, enum: CSV_JOB_STATUSES, default: 'uploaded', index: true },
    columns: { type: [String], default: [] },
    placeholders: { type: [String], default: [] },
    /** placeholder -> CSV column */
    mapping: { type: Schema.Types.Mixed, default: {} },
    /** column whose values must be unique (e.g. bib number) */
    uniqueColumn: String,
    requiredPlaceholders: { type: [String], default: [] },
    stats: {
      total: { type: Number, default: 0 },
      valid: { type: Number, default: 0 },
      invalid: { type: Number, default: 0 },
      duplicates: { type: Number, default: 0 },
      missing: { type: Number, default: 0 },
      overflow: { type: Number, default: 0 },
      generated: { type: Number, default: 0 },
    },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    outputs: {
      zip: { bucket: String, key: String, sizeBytes: Number },
      combinedPdf: { bucket: String, key: String },
      report: { bucket: String, key: String },
    },
    error: String,
    /** Approved ProofVersion whose snapshot the outputs were rendered from (production provenance). */
    proofVersion: { type: Schema.Types.ObjectId, ref: 'ProofVersion' },
    /** Job this one was cloned from (reorders). */
    clonedFrom: { type: Schema.Types.ObjectId, ref: 'CSVJob' },
    queuedAt: Date,
    startedAt: Date,
    finishedAt: Date,
  },
  { timestamps: true },
);

export type ICSVJob = InferSchemaType<typeof csvJobSchema> & { _id: Types.ObjectId };
export const CSVJob = model('CSVJob', csvJobSchema);
