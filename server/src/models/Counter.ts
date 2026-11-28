import { Schema, model } from 'mongoose';

/** Atomic sequence generator for human-friendly numbers (orders, invoices). */
const counterSchema = new Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});
export const Counter = model('Counter', counterSchema);

export async function nextSequence(name: string): Promise<number> {
  const doc = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return doc!.seq;
}

/** e.g. DH-2026-000042 */
export async function nextNumber(prefix: string, name: string): Promise<string> {
  const year = new Date().getFullYear();
  const seq = await nextSequence(`${name}-${year}`);
  return `${prefix}-${year}-${String(seq).padStart(6, '0')}`;
}
