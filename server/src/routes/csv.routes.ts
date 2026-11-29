import { Router, type Request, type Response } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import { csvUpload } from '../middleware/upload';
import { validate } from '../middleware/validate';
import * as svc from '../services/csv.service';
import { ApiError } from '../utils/ApiError';
import { created, ok, pageMeta, pageParams, paginated } from '../utils/response';
import { createCsvJobBody, csvJobParams, csvMappingBody, csvPreviewBody, csvRowsQuery } from '../validators/csv.validators';

const r = Router();
r.use(authenticate);

r.post('/jobs', csvUpload.single('file'), validate({ body: createCsvJobBody }), async (req: Request, res: Response) => {
  if (!req.file) throw ApiError.badRequest('Attach the CSV in multipart field "file"');
  return created(res, await svc.createCsvJob(req.user!, { buffer: req.file.buffer, originalName: req.file.originalname }, req.valid.body.designId));
});

r.get('/jobs/:id', validate({ params: csvJobParams }), async (req: Request, res: Response) =>
  ok(res, svc.toCsvJobDto(await svc.getJobForUser(req.user!, req.valid.params.id))),
);

r.get('/jobs/:id/rows', validate({ params: csvJobParams, query: csvRowsQuery }), async (req: Request, res: Response) => {
  const p = pageParams(req.valid.query, 50, 200);
  const { rows, total } = await svc.listRows(req.user!, req.valid.params.id, { ...p, status: req.valid.query.status });
  return paginated(res, rows, pageMeta(p.page, p.limit, total));
});

r.patch('/jobs/:id/mapping', validate({ params: csvJobParams, body: csvMappingBody }), async (req: Request, res: Response) =>
  ok(res, await svc.updateMapping(req.user!, req.valid.params.id, req.valid.body)),
);

r.post('/jobs/:id/preview', validate({ params: csvJobParams, body: csvPreviewBody }), async (req: Request, res: Response) =>
  ok(res, await svc.previewRows(req.user!, req.valid.params.id, req.valid.body.rows)),
);

r.post('/jobs/:id/process', authorize('admin'), validate({ params: csvJobParams }), async (req: Request, res: Response) =>
  ok(res, await svc.requestProcessing(req.user!, req.valid.params.id), undefined, 202),
);

r.get('/jobs/:id/download', authorize('admin'), validate({ params: csvJobParams }), async (req: Request, res: Response) =>
  ok(res, await svc.downloadZip(req.user!, req.valid.params.id, req)),
);

export default r;
