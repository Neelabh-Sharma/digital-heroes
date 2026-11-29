import type { Request, Response } from 'express';
import * as orders from '../services/order.service';
import * as proofs from '../services/proof.service';
import * as invoices from '../services/invoice.service';
import { Notification } from '../models';
import { Types } from 'mongoose';
import { created, ok, paginated, pageMeta } from '../utils/response';
import { ApiError } from '../utils/ApiError';
import { toObjectId } from '../utils/ownership';

/* ---------------- orders ---------------- */
export async function createOrder(req: Request, res: Response) {
  return created(res, await orders.createOrder(req.user!, req.valid.body));
}
export async function listOrders(req: Request, res: Response) {
  const r = await orders.listOrders(req.user!, req.valid.query);
  return paginated(res, r.data, r.meta);
}
export async function getOrder(req: Request, res: Response) {
  return ok(res, await orders.getOrderDetail(req.user!, req.valid.params.id));
}
export async function cancelOrder(req: Request, res: Response) {
  return ok(res, await orders.cancelOrder(req.user!, req.valid.params.id, req.valid.body?.reason));
}
export async function reorder(req: Request, res: Response) {
  return created(res, await orders.reorder(req.user!, req.valid.params.id));
}
export async function reviseArtwork(req: Request, res: Response) {
  const { orderId, itemId } = req.valid.params;
  return ok(res, await orders.reviseItemArtwork(req.user!, orderId, itemId, req.valid.body));
}

/* ---------------- proofs ---------------- */
export async function listProofs(req: Request, res: Response) {
  const r = await proofs.listProofs(req.user!, req.valid.query);
  return paginated(res, r.data, r.meta);
}
export async function getProof(req: Request, res: Response) {
  return ok(res, await proofs.getProof(req.user!, req.valid.params.id));
}
export async function issueVersion(req: Request, res: Response) {
  const v = await proofs.issueVersion({
    itemId: req.valid.params.itemId,
    actor: { id: req.user!.id, role: 'admin' },
    notes: req.valid.body.notes,
    supersedeApproved: req.valid.body.supersedeApproved,
    reason: req.valid.body.reason,
    req,
  });
  return created(res, await proofs.versionDTO(v));
}
export async function approveVersion(req: Request, res: Response) {
  return ok(res, await proofs.approveVersion(req.user!, req.valid.params.versionId, req.valid.body.checksum, req));
}
export async function requestChanges(req: Request, res: Response) {
  return created(res, await proofs.requestChanges(req.user!, req.valid.params.versionId, req.valid.body.message, req));
}
export async function addComment(req: Request, res: Response) {
  return created(res, await proofs.addComment(req.user!, req.valid.params.versionId, req.valid.body.message));
}

/* ---------------- invoices ---------------- */
export async function listInvoices(req: Request, res: Response) {
  const r = await invoices.listInvoices(req.user!, req.valid.query);
  return paginated(res, r.data, r.meta);
}
export async function getInvoice(req: Request, res: Response) {
  return ok(res, await invoices.getInvoice(req.user!, req.valid.params.id));
}
export async function downloadInvoice(req: Request, res: Response) {
  return ok(res, await invoices.invoiceDownloadUrl(req.user!, req.valid.params.id));
}

/* ---------------- notifications (always the caller's own) ---------------- */
export async function listNotifications(req: Request, res: Response) {
  const { page, limit, unread } = req.valid.query;
  const filter: Record<string, unknown> = { user: new Types.ObjectId(req.user!.id) };
  if (unread === 'true') filter.readAt = { $exists: false };
  if (unread === 'false') filter.readAt = { $exists: true };
  const [data, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).select('-email -user').lean(),
    Notification.countDocuments(filter),
  ]);
  return paginated(res, data, pageMeta(page, limit, total));
}
export async function unreadCount(req: Request, res: Response) {
  return ok(res, { count: await Notification.countDocuments({ user: req.user!.id, readAt: { $exists: false } }) });
}
export async function markRead(req: Request, res: Response) {
  const n = await Notification.findOneAndUpdate(
    { _id: toObjectId(req.valid.params.id, 'Notification'), user: req.user!.id },
    { $set: { readAt: new Date() } },
    { new: true },
  )
    .select('-email -user')
    .lean();
  if (!n) throw ApiError.notFound('Notification');
  return ok(res, n);
}
export async function markAllRead(req: Request, res: Response) {
  const r = await Notification.updateMany({ user: req.user!.id, readAt: { $exists: false } }, { $set: { readAt: new Date() } });
  return ok(res, { updated: r.modifiedCount });
}
