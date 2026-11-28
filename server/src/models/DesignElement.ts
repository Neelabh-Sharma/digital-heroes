import { Schema, model, InferSchemaType } from 'mongoose';

/**
 * A single element on a design canvas.
 *
 * Coordinate system (shared by the React designer and the server renderer):
 *  - units are millimetres; origin (0,0) is the top-left of the TRIM box (finished size)
 *  - the bleed box spans [-bleedMm, width+bleedMm]; the safe box spans [safeMm, width-safeMm]
 *  - (x, y, width, height) describe the UNROTATED box; rotation (degrees) is about the box centre
 *  - fontSize and letterSpacing are in points (1pt = 0.3528mm)
 *  - text may contain {{placeholder}} tokens which the CSV variable-data engine replaces per row
 *
 * Elements are embedded inside Design / ProductTemplate / ProofVersion snapshots (not referenced)
 * so a design is saved atomically and a proof snapshot can never drift from what was approved.
 * The `DesignElement` model is registered for completeness (schema reuse, ad-hoc validation).
 */
export const ELEMENT_TYPES = ['text', 'image', 'shape'] as const;

export const designElementSchema = new Schema(
  {
    id: { type: String, required: true, maxlength: 64 },
    type: { type: String, enum: ELEMENT_TYPES, required: true },
    name: { type: String, maxlength: 80 },
    x: { type: Number, required: true },
    y: { type: Number, required: true },
    width: { type: Number, required: true, min: 0.5 },
    height: { type: Number, required: true, min: 0.5 },
    rotation: { type: Number, default: 0, min: -360, max: 360 },
    opacity: { type: Number, default: 1, min: 0, max: 1 },
    locked: { type: Boolean, default: false },
    zIndex: { type: Number, default: 0 },

    // text
    text: { type: String, maxlength: 2000 },
    fontFamily: { type: String, maxlength: 60 },
    fontWeight: { type: Number, enum: [400, 700], default: 400 },
    fontSize: { type: Number, min: 1, max: 1000 },
    fill: { type: String, maxlength: 30, default: '#111111' },
    align: { type: String, enum: ['left', 'center', 'right'], default: 'left' },
    verticalAlign: { type: String, enum: ['top', 'middle', 'bottom'], default: 'top' },
    letterSpacing: { type: Number, default: 0, min: -20, max: 100 },
    lineHeight: { type: Number, default: 1.2, min: 0.6, max: 4 },
    fit: { type: String, enum: ['none', 'shrink'], default: 'none' },
    minFontSize: { type: Number, min: 1 },
    maxFontSize: { type: Number, min: 1 },
    textTransform: { type: String, enum: ['none', 'uppercase'], default: 'none' },

    // image
    artworkFile: { type: Schema.Types.ObjectId, ref: 'ArtworkFile' },
    imageFit: { type: String, enum: ['contain', 'cover', 'stretch'], default: 'contain' },

    // shape
    shape: { type: String, enum: ['rect', 'ellipse'], default: 'rect' },
    stroke: { type: String, maxlength: 30 },
    strokeWidth: { type: Number, default: 0, min: 0, max: 50 },
    cornerRadius: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

export type IDesignElement = InferSchemaType<typeof designElementSchema>;
export const DesignElement = model('DesignElement', designElementSchema);
