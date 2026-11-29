import { z } from 'zod';
import { ORDER_STATUSES, PAYMENT_STATUSES, PROOF_STATUSES, ROLES } from '../models';

export const objectId = z.string().trim().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
export const idParams = z.object({ id: objectId });

const optionValue = z.union([z.string().max(500), z.number().finite(), z.boolean()]);

const addressSchema = z
  .object({
    line1: z.string().trim().max(200).optional(),
    line2: z.string().trim().max(200).optional(),
    city: z.string().trim().max(100).optional(),
    state: z.string().trim().max(100).optional(),
    postalCode: z.string().trim().max(20).optional(),
    country: z.string().trim().max(2).optional(),
  })
  .strip();

/**
 * One order line. Unknown keys (e.g. a client-sent `price`, `total`, `pricing`) are STRIPPED -
 * prices are always recomputed on the server.
 */
export const orderItemInputSchema = z
  .object({
    productId: objectId,
    widthMm: z.coerce.number().positive().max(5000),
    heightMm: z.coerce.number().positive().max(5000),
    quantity: z.coerce.number().int().min(1).max(1_000_000),
    materialId: objectId.optional(),
    finishId: objectId.optional(),
    options: z.record(optionValue).optional(),
    designId: objectId.optional(),
    artworkFileIds: z.array(objectId).max(10).optional(),
    csvJobId: objectId.optional(),
  })
  .strip()
  .superRefine((v, ctx) => {
    const sources = Number(!!v.designId) + Number(!!v.artworkFileIds?.length);
    if (sources !== 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['designId'], message: 'Each item needs exactly one artwork source: designId OR artworkFileIds' });
    }
    if (v.csvJobId && !v.designId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['csvJobId'], message: 'Variable data (CSV) requires a designer artwork (designId)' });
    }
  });

export const createOrderSchema = z
  .object({
    items: z.array(orderItemInputSchema).min(1, 'Add at least one item').max(25),
    customerDetails: z
      .object({
        name: z.string().trim().min(1).max(120),
        email: z.string().trim().toLowerCase().email().max(254),
        phone: z.string().trim().max(30).optional(),
        company: z.string().trim().max(160).optional(),
        address: addressSchema.optional(),
      })
      .strip()
      .optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strip();

const csvList = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(z.enum(values)));

export const listOrdersQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: csvList(ORDER_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
  customer: objectId.optional(),
  category: z.string().trim().max(80).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  archived: z.enum(['true', 'false', 'all']).optional(),
});

export const cancelOrderSchema = z.object({ reason: z.string().trim().max(500).optional() }).strip();

export const itemParams = z.object({ orderId: objectId, itemId: objectId });

export const artworkRevisionSchema = z
  .object({ designId: objectId.optional(), artworkFileIds: z.array(objectId).min(1).max(10).optional() })
  .strip()
  .refine((v) => Number(!!v.designId) + Number(!!v.artworkFileIds?.length) === 1, {
    message: 'Provide exactly one of designId or artworkFileIds',
    path: ['designId'],
  });

export const checkoutSchema = z.object({ orderId: objectId }).strip();
export const orderIdParams = z.object({ orderId: objectId });

/* ---------------- proofs ---------------- */
export const listProofsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(PROOF_STATUSES).optional(),
  order: objectId.optional(),
});
export const issueVersionSchema = z
  .object({
    notes: z.string().trim().max(2000).optional(),
    supersedeApproved: z.boolean().optional(),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strip()
  .refine((v) => !v.supersedeApproved || !!v.reason, { message: 'A reason is required to supersede an approved proof', path: ['reason'] });
export const itemIdParams = z.object({ itemId: objectId });
export const versionIdParams = z.object({ versionId: objectId });
export const approveSchema = z.object({ checksum: z.string().trim().min(1).max(128) }).strip();
export const messageSchema = z.object({ message: z.string().trim().min(1).max(4000) }).strip();

/* ---------------- invoices / notifications ---------------- */
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  order: objectId.optional(),
});
export const notificationsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unread: z.enum(['true', 'false']).optional(),
});

/* ---------------- admin / reports ---------------- */
export const statusChangeSchema = z.object({ to: z.enum(ORDER_STATUSES), note: z.string().trim().max(500).optional() }).strip();
export const customersQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
});
export const userPatchSchema = z
  .object({ isActive: z.boolean().optional(), role: z.enum(ROLES).optional() })
  .strict()
  .refine((v) => v.isActive !== undefined || v.role !== undefined, { message: 'Nothing to update' });
export const auditQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(60).optional(),
  entityId: objectId.optional(),
  actor: objectId.optional(),
});
export const rangeQuery = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() });
