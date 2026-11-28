import { Schema, model } from 'mongoose';

/** Store-wide key/value settings editable from the admin console (business details, proof watermark...). */
const settingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, trim: true },
    value: { type: Schema.Types.Mixed, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
export const Setting = model('Setting', settingSchema);

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  businessName: 'Digital Heroes Print Co.',
  supportEmail: 'support@digitalheroes.co.in',
  businessAddress: 'Unit 4, Maker Yard, Bengaluru 560001, India',
  gstin: '29ABCDE1234F1Z5',
  proofWatermark: 'PROOF - NOT FOR PRINT',
  invoicePrefix: 'INV',
  orderPrefix: 'DH',
};
