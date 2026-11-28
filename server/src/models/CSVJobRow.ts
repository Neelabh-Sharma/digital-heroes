import { Schema, model, InferSchemaType, Types } from 'mongoose';

/** One CSV data row with its validation outcome and generated artwork. */
const rowIssueSchema = new Schema(
  {
    field: String,
    code: { type: String, enum: ['MISSING_VALUE', 'DUPLICATE', 'TEXT_OVERFLOW', 'TOO_LONG', 'INVALID_CHARACTERS', 'RENDER_FAILED'] },
    message: String,
  },
  { _id: false },
);

const csvJobRowSchema = new Schema(
  {
    job: { type: Schema.Types.ObjectId, ref: 'CSVJob', required: true, index: true },
    rowIndex: { type: Number, required: true }, // 1-based data row (excluding header)
    data: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: ['pending', 'valid', 'invalid', 'generated', 'failed'], default: 'pending', index: true },
    issues: { type: [rowIssueSchema], default: [] },
    warnings: { type: [String], default: [] },
    /** placeholder -> final font size used after shrink-to-fit */
    fit: { type: Schema.Types.Mixed, default: {} },
    output: { fileName: String, key: String },
  },
  { timestamps: true },
);
csvJobRowSchema.index({ job: 1, rowIndex: 1 }, { unique: true });

export type ICSVJobRow = InferSchemaType<typeof csvJobRowSchema> & { _id: Types.ObjectId };
export const CSVJobRow = model('CSVJobRow', csvJobRowSchema);
