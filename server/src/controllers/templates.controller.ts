import type { Request, Response } from 'express';
import * as catalog from '../services/catalog.service';
import { audit } from '../services/audit.service';
import { created, ok } from '../utils/response';

const isAdmin = (req: Request) => req.user?.role === 'admin';

export async function listTemplates(req: Request, res: Response) {
  const { product, all } = req.valid.query ?? {};
  return ok(res, await catalog.listTemplates(product, !!all && isAdmin(req)));
}

export async function getTemplate(req: Request, res: Response) {
  return ok(res, await catalog.getTemplate(req.valid.params.id, isAdmin(req)));
}

export async function createTemplate(req: Request, res: Response) {
  const t = await catalog.createTemplate(req.valid.body);
  await audit({ actor: req.user, action: 'template.create', entityType: 'ProductTemplate', entityId: t._id, summary: `Created template ${t.name}`, req });
  return created(res, t);
}

export async function updateTemplate(req: Request, res: Response) {
  const t = await catalog.updateTemplate(req.valid.params.id, req.valid.body);
  await audit({ actor: req.user, action: 'template.update', entityType: 'ProductTemplate', entityId: t._id, summary: `Updated template ${t.name}`, req });
  return ok(res, t);
}

export async function deleteTemplate(req: Request, res: Response) {
  const t = await catalog.deactivateTemplate(req.valid.params.id);
  await audit({ actor: req.user, action: 'template.deactivate', entityType: 'ProductTemplate', entityId: t._id, summary: `Deactivated template ${t.name}`, req });
  return ok(res, t);
}
