import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import { requireAdmin } from '../middleware/auth';
import { validate } from '../middleware/validate';
import * as svc from '../services/production.service';
import { ok } from '../utils/response';

const objectId = z.string().refine((v) => Types.ObjectId.isValid(v), 'Invalid id');
const orderParams = z.object({ orderId: objectId });
const itemParams = z.object({ itemId: objectId });
const fileParams = z.object({ fileId: objectId });

const r = Router();
r.use(...requireAdmin);

r.get('/queue', async (_req: Request, res: Response) => ok(res, await svc.productionQueue()));
r.get('/orders/:orderId', validate({ params: orderParams }), async (req: Request, res: Response) => ok(res, await svc.productionStatus(req.valid.params.orderId)));
r.post('/orders/:orderId/generate', validate({ params: orderParams }), async (req: Request, res: Response) =>
  ok(res, await svc.generateForOrder(req.valid.params.orderId, req.user!)),
);
r.post('/items/:itemId/generate', validate({ params: itemParams }), async (req: Request, res: Response) => {
  const files = await svc.generateProductionFiles(req.valid.params.itemId, req.user!);
  return ok(res, files.map(svc.toProductionFileDto));
});
r.get('/files/:fileId/download', validate({ params: fileParams }), async (req: Request, res: Response) =>
  ok(res, await svc.downloadProductionFile(req.valid.params.fileId, req.user!, req)),
);

export default r;
