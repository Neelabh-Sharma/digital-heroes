import { Schema, model, InferSchemaType, Types, HydratedDocument } from 'mongoose';

export const ROLES = ['customer', 'admin'] as const;
export type Role = (typeof ROLES)[number];

const addressSchema = new Schema(
  {
    label: { type: String, trim: true, maxlength: 60 },
    line1: { type: String, trim: true, maxlength: 200 },
    line2: { type: String, trim: true, maxlength: 200 },
    city: { type: String, trim: true, maxlength: 100 },
    state: { type: String, trim: true, maxlength: 100 },
    postalCode: { type: String, trim: true, maxlength: 20 },
    country: { type: String, trim: true, maxlength: 2, default: 'IN' },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Invalid email address'],
    },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 30 },
    company: { type: String, trim: true, maxlength: 160 },
    /** Reserved for corporate / multi-account ordering (PRD section 14). */
    organization: { type: Schema.Types.ObjectId, ref: 'Organization' },
    role: { type: String, enum: ROLES, default: 'customer', index: true },
    isActive: { type: Boolean, default: true },
    address: { type: addressSchema, default: () => ({}) },
    notificationPrefs: {
      email: { type: Boolean, default: true },
    },
    lastLoginAt: Date,
    passwordChangedAt: Date,
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpires: { type: Date, select: false },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        delete ret.passwordHash;
        delete ret.passwordResetTokenHash;
        delete ret.passwordResetExpires;
        delete ret.__v;
        return ret;
      },
    },
  },
);

userSchema.index({ name: 'text', email: 'text', company: 'text' });

export type IUser = InferSchemaType<typeof userSchema> & { _id: Types.ObjectId };
export type UserDoc = HydratedDocument<IUser>;
export const User = model('User', userSchema);
