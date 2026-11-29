import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import { authenticate } from '../middleware/auth';
import { artworkUpload } from '../middleware/upload';
import { validate } from '../middleware/validate';
import * as svc from '../services/upload.service';
import { ApiError } from '../utils/ApiError';
import { created, ok, pageMeta, pageParams, paginated } from '../utils/response';

const idParams = z.object({ id: z.string().refine((v) => Types.ObjectId.isValid(v), 'Invalid id') });
const uploadBody = z.object({ purpose: z.enum(['design-asset', 'print-ready']).default('design-asset') });
const listQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  purpose: z.enum(['design-asset', 'print-ready']).optional(),
  kind: z.enum(['png', 'jpg', 'svg', 'pdf', 'ai']).optional(),
});

const r = Router();
r.use(authenticate);

r.post('/', artworkUpload.single('file'), validate({ body: uploadBody }), async (req: Request, res: Response) => {
  if (!req.file) throw ApiError.badRequest('Attach the artwork in multipart field "file"');
  const dto = await svc.createUpload(req.user!, { buffer: req.file.buffer, originalName: req.file.originalname, purpose: req.valid.body.purpose });
  return created(res, dto);
});

r.get('/', validate({ query: listQuery }), async (req: Request, res: Response) => {
  const q = req.valid.query;
  const p = pageParams(q);
  const { rows, total } = await svc.listUploads(req.user!, { ...p, purpose: q.purpose, kind: q.kind });
  return paginated(res, rows, pageMeta(p.page, p.limit, total));
});

r.get('/:id', validate({ params: idParams }), async (req: Request, res: Response) => ok(res, await svc.getUpload(req.user!, req.valid.params.id)));

r.delete('/:id', validate({ params: idParams }), async (req: Request, res: Response) => ok(res, await svc.deleteUpload(req.user!, req.valid.params.id)));

export default r;
