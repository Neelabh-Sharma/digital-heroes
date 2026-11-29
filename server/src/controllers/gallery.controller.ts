import type { Request, Response } from 'express';
import { listGallery } from '../services/catalog.service';
import { ok } from '../utils/response';

/** GET /gallery?category=<divisionSlug> - curated portfolio items stored in Setting "gallery". */
export async function getGallery(req: Request, res: Response) {
  return ok(res, await listGallery(req.valid.query?.category));
}
