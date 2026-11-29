import type { Request, Response } from 'express';
import * as svc from '../services/design.service';
import { created, ok, pageMeta, pageParams, paginated } from '../utils/response';

export async function list(req: Request, res: Response) {
  const q = req.valid.query ?? {};
  const p = pageParams(q);
  const { rows, total } = await svc.listDesigns(req.user!, { ...p, product: q.product });
  return paginated(res, rows, pageMeta(p.page, p.limit, total));
}

export async function get(req: Request, res: Response) {
  const d = await svc.getDesignForUser(req.user!, req.valid.params.id);
  return ok(res, await svc.toDesignDto(d));
}

export async function create(req: Request, res: Response) {
  return created(res, await svc.createDesign(req.user!, req.valid.body));
}

export async function update(req: Request, res: Response) {
  return ok(res, await svc.updateDesign(req.user!, req.valid.params.id, req.valid.body));
}

export async function remove(req: Request, res: Response) {
  return ok(res, await svc.archiveDesign(req.user!, req.valid.params.id));
}

export async function duplicate(req: Request, res: Response) {
  return created(res, await svc.duplicateDesign(req.user!, req.valid.params.id));
}

export async function preview(req: Request, res: Response) {
  return ok(res, await svc.previewDesign(req.user!, req.valid.params.id, req.valid.body?.variables));
}

export async function exportDesign(req: Request, res: Response) {
  return ok(res, await svc.exportDesign(req.user!, req.valid.params.id, req.valid.query.format));
}
