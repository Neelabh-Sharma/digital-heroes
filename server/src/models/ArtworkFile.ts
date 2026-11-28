import { Schema, model, InferSchemaType, Types } from 'mongoose';

export const ARTWORK_KINDS = ['png', 'jpg', 'svg', 'pdf', 'ai', 'csv'] as const;
export type ArtworkKind = (typeof ARTWORK_KINDS)[number];

/**
 * Metadata for a customer upload. The binary lives in private Supabase Storage
 * (bucket/key); MongoDB stores ownership, technical metadata and preview info.
 * The original upload is always preserved untouched.
 */
const artworkFileSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    originalName: { type: String, required: true, maxlength: 255 },
    mimeType: { type: String, required: true },
    kind: { type: String, enum: ARTWORK_KINDS, required: true },
    purpose: { type: String, enum: ['design-asset', 'print-ready', 'csv'], default: 'design-asset' },
    sizeBytes: { type: Number, required: true },
    checksum: { type: String, required: true },
    storage: {
      bucket: { type: String, required: true },
      key: { type: String, required: true },
    },
    preview: {
      supported: { type: Boolean, default: false },
      bucket: String,
      key: String,
      widthPx: Number,
      heightPx: Number,
      /** Human-readable explanation when a visual preview cannot be generated (PDF/AI). */
      note: String,
    },
    meta: {
      widthPx: Number,
      heightPx: Number,
      dpi: Number,
      pageCount: Number,
      pageWidthMm: Number,
      pageHeightMm: Number,
      hasAlpha: Boolean,
      colorSpace: String,
    },
    warnings: { type: [String], default: [] },
    deletedAt: Date,
  },
  { timestamps: true },
);

export type IArtworkFile = InferSchemaType<typeof artworkFileSchema> & { _id: Types.ObjectId };
export const ArtworkFile = model('ArtworkFile', artworkFileSchema);
