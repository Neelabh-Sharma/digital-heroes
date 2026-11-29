import { z } from 'zod';
import { Types } from 'mongoose';

const objectId = z.string().refine((v) => Types.ObjectId.isValid(v), 'Invalid id');

export const csvJobParams = z.object({ id: objectId });
export const createCsvJobBody = z.object({ designId: objectId });
export const csvRowsQuery = z.object({
  status: z.enum(['pending', 'valid', 'invalid', 'generated', 'failed']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export const csvMappingBody = z.object({
  mapping: z.record(z.string().max(200)),
  uniqueColumn: z.string().max(200).nullable().optional(),
  requiredPlaceholders: z.array(z.string().max(40)).max(50).optional(),
});
export const csvPreviewBody = z.object({ rows: z.array(z.number().int().min(1)).max(3).optional() });
