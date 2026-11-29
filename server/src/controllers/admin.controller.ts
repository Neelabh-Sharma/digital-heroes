import type { Request, Response } from 'express';
import * as admin from '../services/admin.service';
import * as reports from '../services/report.service';
import { getOrderDetail } from '../services/order.service';
import { enqueueProductionFiles, transition } from '../services/pipeline.service';
import { ok, paginated } from '../utils/response';
import { parseOrThrow } from '../middleware/validate';
import { toObjectId } from '../utils/ownership';

export async function overview(_req: Request, res: Response) {
  return ok(res, await admin.overview());
}

export async function changeStatus(req: Request, res: Response) {
  const { to, note } = req.valid.body;
  const order = await transition(toObjectId(req.valid.params.id, 'Order'), to, req.user!, note, { req });
  // Entering production: make sure print files exist (idempotent; failures are logged by the job).
  if (to === 'PRODUCTION') await enqueueProductionFiles(order._id);
  return ok(res, await getOrderDetail(req.user!, String(order._id)));
}

export async function archive(req: Request, res: Response) {
  return ok(res, await admin.setArchived(req.user!, req.valid.params.id, true));
}
export async function unarchive(req: Request, res: Response) {
  return ok(res, await admin.setArchived(req.user!, req.valid.params.id, false));
}

export async function listCustomers(req: Request, res: Response) {
  const r = await admin.listCustomers(req.valid.query);
  return paginated(res, r.data, r.meta);
}
export async function getCustomer(req: Request, res: Response) {
  return ok(res, await admin.getCustomer(req.valid.params.id));
}
export async function updateUser(req: Request, res: Response) {
  return ok(res, await admin.updateUser(req.user!, req.valid.params.id, req.valid.body));
}

export async function getSettings(_req: Request, res: Response) {
  return ok(res, await admin.getSettings());
}
export async function patchSettings(req: Request, res: Response) {
  const patch = parseOrThrow(admin.settingsPatchSchema, req.body);
  return ok(res, await admin.updateSettings(req.user!, patch));
}

export async function auditLogs(req: Request, res: Response) {
  const r = await admin.listAuditLogs(req.valid.query);
  return paginated(res, r.data, r.meta);
}

export async function reportSummary(req: Request, res: Response) {
  return ok(res, await reports.summary(req.valid.query.from, req.valid.query.to));
}

export async function xeroExport(req: Request, res: Response) {
  const { csv, fileName } = await reports.xeroExportCsv(req.valid.query.from, req.valid.query.to);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).send(csv);
}
