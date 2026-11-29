/**
 * Proofs & approvals.
 *
 *  - A Proof (one per order item) holds immutable ProofVersions v1, v2, ...
 *  - Each version stores the exact artwork snapshot, watermarked preview PNG + proof PDF and a
 *    checksum = sha256(canonical JSON of snapshot + asset checksums + CSV job id). The customer
 *    approves a specific checksum, so what was approved is provable and can never drift.
 *  - Issuing a new version supersedes the previous pending one. An APPROVED version is never
 *    silently replaced: only an admin with `supersedeApproved + reason` can issue a revision, and
 *    the approved record stays approved/immutable (it is only linked via `supersededBy`).
 *  - Approvals are logged (ProofApproval) with name, email, IP, user agent, timestamp, checksum.
 *  - When every item is approved, the order becomes productionReady and print files are queued.
 *
 * Reorder carry-over (design decision): a reorder clones the artwork snapshot of the APPROVED
 * version of the source item. When proof v1 of such an item is issued and its snapshot is
 * byte-for-byte (canonically) identical to the source approved snapshot, v1 is recorded as
 * approved with `method: 'reorder_carryover'` and `carriedFrom` = the ORIGINAL customer approval
 * (chains of reorders always point at the root customer approval). No approval is invented: the
 * record re-uses the original approver identity and states that it was carried forward. If the
 * customer revised the artwork on the reorder, no carry-over happens and a normal proof is issued.
 */
import type { Request } from 'express';
import { Types } from 'mongoose';
import {
  Order,
  OrderItem,
  Proof,
  ProofApproval,
  ProofChangeRequest,
  ProofVersion,
  PROOF_STATUSES,
  type OrderStatus,
} from '../models';
import type { AuthUser } from '../middleware/auth';
import { ApiError } from '../utils/ApiError';
import { sha256 } from '../utils/crypto';
import { orderDirectory } from '../utils/naming';
import { assertOwnerOrAdmin, scopeToOwner, toObjectId } from '../utils/ownership';
import { pageMeta } from '../utils/response';
import { logger } from '../utils/logger';
import { renderPdf, renderProofPreview, type DesignSnapshot } from './render';
import { sampleVariables } from './csv.service';
import { BUCKETS, signedUrl, storage } from './storage.service';
import { audit } from './audit.service';
import { notify, notifyAdmins } from './notification.service';
import { getSetting } from './admin.service';
import { enqueue, registerJob } from '../jobs';
import {
  recomputeProductionReady,
  systemOnBehalfOf,
  transition,
  withTransaction,
  SYSTEM_ACTOR,
  type PipelineActor,
} from './pipeline.service';

/* ------------------------------------------------------------------ */
/* Checksums                                                           */
/* ------------------------------------------------------------------ */

/** Deterministic JSON: keys sorted recursively, ObjectIds/Dates normalised via JSON. */
export function canonicalJson(value: unknown): string {
  const plain = JSON.parse(JSON.stringify(value ?? null));
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.keys(v as Record<string, unknown>)
          .sort()
          .map((k) => [k, sort((v as Record<string, unknown>)[k])]),
      );
    }
    return v;
  };
  return JSON.stringify(sort(plain));
}

export const snapshotHash = (snapshot: unknown) => sha256(canonicalJson(snapshot));

/** Checksum of what a proof version represents: snapshot + binary asset checksums + CSV data set. */
export function proofChecksum(snapshot: unknown, csvJobId?: unknown): string {
  const assetChecksums = (snapshot as Partial<DesignSnapshot> | null)?.assetChecksums ?? {};
  return sha256(canonicalJson({ snapshot, assetChecksums, csvJob: csvJobId ? String(csvJobId) : null }));
}

/* ------------------------------------------------------------------ */
/* Issue a version                                                     */
/* ------------------------------------------------------------------ */

const ISSUABLE_STATUSES: OrderStatus[] = ['ORDER', 'ARTWORK', 'PROOF'];

export interface IssueVersionInput {
  itemId: string;
  actor: PipelineActor;
  notes?: string;
  supersedeApproved?: boolean;
  reason?: string;
  req?: Request;
  /** Move the order ORDER -> ARTWORK -> PROOF when possible (default true). */
  syncOrder?: boolean;
}

interface CarryOver {
  rootApprovalId: Types.ObjectId;
  approval: { approvedBy: unknown; approvedByName?: string | null; approvedByEmail?: string | null; approvedAt?: Date | null };
  sourceOrderNumber: string;
  sourceVersion: number;
}

/** Is this (reorder) item eligible to carry over the approval of its source item? */
async function findCarryOver(item: { reorderOfItem?: unknown; designSnapshot?: unknown }): Promise<CarryOver | null> {
  if (!item.reorderOfItem) return null;
  const src = await OrderItem.findById(item.reorderOfItem).select('approvedProofVersion order').lean();
  if (!src?.approvedProofVersion) return null;
  const srcVersion = await ProofVersion.findById(src.approvedProofVersion).lean();
  if (!srcVersion || srcVersion.status !== 'approved') return null;
  const approval = await ProofApproval.findOne({ proofVersion: srcVersion._id }).lean();
  if (!approval) return null;
  if (snapshotHash(srcVersion.designSnapshot) !== snapshotHash(item.designSnapshot)) return null;
  const srcOrder = await Order.findById(src.order).select('orderNumber').lean();
  const root = approval.method === 'reorder_carryover' && approval.carriedFrom ? approval.carriedFrom : approval._id;
  const rootApproval = root === approval._id ? approval : ((await ProofApproval.findById(root).lean()) ?? approval);
  return {
    rootApprovalId: root as Types.ObjectId,
    approval: rootApproval,
    sourceOrderNumber: srcOrder?.orderNumber ?? 'previous order',
    sourceVersion: srcVersion.version,
  };
}

async function renderProofFiles(
  snapshot: DesignSnapshot,
  csvJob: unknown,
  keyBase: string,
): Promise<{ previewPng: { bucket: string; key: string }; proofPdf: { bucket: string; key: string } }> {
  const watermark = (await getSetting<string>('proofWatermark')) || 'PROOF';
  const variables = csvJob ? ((await sampleVariables(String(csvJob))) ?? undefined) : undefined;
  try {
    const [preview, pdf] = await Promise.all([
      renderProofPreview(snapshot, { watermark, variables, showGuides: true }),
      renderPdf(snapshot, { watermark, variables, includeBleed: true, showGuides: false }),
    ]);
    const s = storage();
    const [p, d] = await Promise.all([
      s.put(BUCKETS.proofs, `${keyBase}-preview.png`, preview.buffer, 'image/png'),
      s.put(BUCKETS.proofs, `${keyBase}-proof.pdf`, pdf.buffer, 'application/pdf'),
    ]);
    return { previewPng: { bucket: p.bucket, key: p.key }, proofPdf: { bucket: d.bucket, key: d.key } };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    logger.error({ err }, 'Proof render failed');
    throw new ApiError(500, 'PROOF_RENDER_FAILED', `Could not render the proof: ${(err as Error).message}`);
  }
}

export async function issueVersion(input: IssueVersionInput) {
  const { actor } = input;
  const item = await OrderItem.findById(toObjectId(input.itemId, 'Order item'));
  if (!item) throw ApiError.notFound('Order item');
  const order = await Order.findById(item.order);
  if (!order) throw ApiError.notFound('Order');
  if (order.paymentStatus !== 'paid' || !ISSUABLE_STATUSES.includes(order.status as OrderStatus)) {
    throw new ApiError(409, 'PROOF_NOT_ALLOWED', `Proofs can only be issued for paid orders in ORDER/ARTWORK/PROOF (order is ${order.status})`);
  }
  if (!item.designSnapshot) throw new ApiError(422, 'NO_ARTWORK', 'This item has no artwork to proof');

  let proof = await Proof.findOneAndUpdate(
    { orderItem: item._id },
    { $setOnInsert: { order: order._id, orderItem: item._id, customer: order.customer, status: 'draft', currentVersion: 0 } },
    { upsert: true, new: true },
  );
  const approvedVersionId = proof.approvedVersion;
  if (approvedVersionId) {
    if (actor.role !== 'admin' || !input.supersedeApproved) {
      throw new ApiError(
        409,
        'PROOF_ALREADY_APPROVED',
        'This item already has an approved proof. An admin must explicitly supersede it (supersedeApproved + reason).',
      );
    }
    if (!input.reason?.trim()) throw ApiError.validation('A reason is required to supersede an approved proof');
  }

  const versionNumber = proof.currentVersion + 1;
  const snapshot = item.designSnapshot as DesignSnapshot;
  const checksum = proofChecksum(snapshot, item.csvJob);
  const keyBase = `${orderDirectory(order.orderNumber)}/proofs/L${item.lineNumber}-v${versionNumber}-${Date.now().toString(36)}`;
  const files = await renderProofFiles(snapshot, item.csvJob, keyBase);
  const carry = versionNumber === 1 && !approvedVersionId ? await findCarryOver(item) : null;

  const now = new Date();
  const createdBy = actor.id ?? String(order.customer);
  const source = item.csvJob ? 'csv' : item.artworkSource === 'upload' ? 'upload' : 'designer';
  const notes =
    input.notes?.trim() ||
    (carry ? `Repeat of ${carry.sourceOrderNumber} proof v${carry.sourceVersion} - artwork unchanged, approval carried forward.` : undefined);

  let versionId!: Types.ObjectId;
  await withTransaction(async (session) => {
    const p = await Proof.findById(proof._id).session(session);
    if (!p) throw ApiError.notFound('Proof');
    if (p.currentVersion !== proof.currentVersion || String(p.approvedVersion ?? '') !== String(approvedVersionId ?? '')) {
      throw ApiError.conflict('The proof changed while the new version was being prepared - retry');
    }
    const [v] = await ProofVersion.create(
      [
        {
          proof: p._id,
          order: order._id,
          orderItem: item._id,
          version: versionNumber,
          source,
          designSnapshot: snapshot,
          artworkFiles: item.artworkFiles,
          csvJob: item.csvJob,
          files,
          checksum,
          createdBy,
          createdByRole: actor.role,
          notes,
          status: carry ? 'approved' : 'pending',
          decidedAt: carry ? now : undefined,
        },
      ],
      { session },
    );
    versionId = v._id;

    if (p.latestVersion) {
      const prev = await ProofVersion.findById(p.latestVersion).session(session);
      if (prev && !prev.supersededBy && String(prev._id) !== String(approvedVersionId ?? '')) {
        if (prev.status === 'pending') prev.status = 'superseded';
        prev.supersededBy = v._id;
        prev.supersededAt = now;
        await prev.save({ session });
      }
    }
    if (approvedVersionId) {
      // The approved record stays approved & immutable - it is only linked to its replacement.
      const approved = await ProofVersion.findById(approvedVersionId).session(session);
      if (approved && !approved.supersededBy) {
        approved.supersededBy = v._id;
        approved.supersededAt = now;
        approved.supersedeReason = input.reason!.trim();
        await approved.save({ session });
      }
    }
    await ProofChangeRequest.updateMany(
      { proof: p._id, kind: 'change_request', status: 'open' },
      { $set: { status: 'resolved', resolvedByVersion: v._id, resolvedAt: now } },
      { session },
    );

    if (carry) {
      await ProofApproval.create(
        [
          {
            proofVersion: v._id,
            proof: p._id,
            order: order._id,
            version: versionNumber,
            approvedBy: carry.approval.approvedBy,
            approvedByName: carry.approval.approvedByName,
            approvedByEmail: carry.approval.approvedByEmail,
            approvedAt: now,
            method: 'reorder_carryover',
            carriedFrom: carry.rootApprovalId,
            checksum,
            statement: `Approval carried forward from ${carry.sourceOrderNumber} (proof v${carry.sourceVersion}, originally approved ${
              carry.approval.approvedAt ? new Date(carry.approval.approvedAt).toISOString() : ''
            }) - artwork unchanged.`,
          },
        ],
        { session },
      );
    }

    p.currentVersion = versionNumber;
    p.latestVersion = v._id;
    p.status = carry ? 'approved' : 'awaiting_customer';
    p.approvedVersion = carry ? v._id : undefined;
    await p.save({ session });

    await OrderItem.updateOne(
      { _id: item._id },
      carry
        ? { $set: { proof: p._id, proofState: 'approved', approvedProofVersion: v._id } }
        : { $set: { proof: p._id, proofState: 'pending' }, $unset: { approvedProofVersion: 1 } },
      { session },
    );
  });
  proof = (await Proof.findById(proof._id))!;

  await audit({
    actor: actor.id ? { id: actor.id, role: actor.role } : null,
    action: carry ? 'proof.carried_over' : approvedVersionId ? 'proof.approved_superseded' : 'proof.version_issued',
    entityType: 'ProofVersion',
    entityId: versionId,
    summary: `${order.orderNumber} line ${item.lineNumber}: proof v${versionNumber}${carry ? ' (approval carried over)' : ''}`,
    meta: { checksum, supersedeReason: input.reason, carriedFrom: carry ? String(carry.rootApprovalId) : undefined },
    req: input.req,
  });

  const made = input.syncOrder === false ? [] : await syncOrderAfterProofIssue(order._id, actor);
  await notify({
    userId: order.customer,
    type: carry ? 'proof_approved' : 'proof_ready',
    title: carry
      ? `${order.orderNumber}: approved artwork carried over`
      : `${order.orderNumber}: proof v${versionNumber} ready (line ${item.lineNumber})`,
    message: carry
      ? `Line ${item.lineNumber} (${item.productSnapshot?.name ?? 'item'}) uses the artwork you approved on ${carry.sourceOrderNumber}, so no new approval is needed.`
      : approvedVersionId
        ? `We issued a revised proof for line ${item.lineNumber}: ${input.reason}. Please review and approve it.`
        : `Please review proof v${versionNumber} for line ${item.lineNumber} (${item.productSnapshot?.name ?? 'item'}).`,
    link: `/dashboard/proofs/${proof._id}`,
    meta: { orderId: String(order._id), proofId: String(proof._id), version: versionNumber },
    // The PROOF transition already emailed the customer; avoid a duplicate email.
    email: !made.includes('PROOF') && !carry,
  });
  await recomputeProductionReady(order._id);

  return (await ProofVersion.findById(versionId).lean())!;
}

/**
 * After a proof is issued: ORDER -> ARTWORK, and ARTWORK -> PROOF once every item has a pending or
 * approved proof. Customer-triggered changes run as the system "on behalf of" the customer.
 */
export async function syncOrderAfterProofIssue(orderId: unknown, actor: PipelineActor): Promise<OrderStatus[]> {
  const made: OrderStatus[] = [];
  const tActor = actor.role === 'customer' ? systemOnBehalfOf(actor.id) : actor;
  let order = await Order.findById(orderId).select('status').lean();
  if (order?.status === 'ORDER') {
    await transition(orderId, 'ARTWORK', tActor, 'Artwork stage started', { quiet: true });
    made.push('ARTWORK');
    order = await Order.findById(orderId).select('status').lean();
  }
  if (order?.status === 'ARTWORK') {
    const items = await OrderItem.find({ order: orderId }).select('proofState').lean();
    if (items.length && items.every((i) => i.proofState === 'pending' || i.proofState === 'approved')) {
      await transition(orderId, 'PROOF', tActor, 'Proofs issued for every item');
      made.push('PROOF');
    }
  }
  return made;
}

/* ------------------------------------------------------------------ */
/* Auto-issue after payment (background job)                          */
/* ------------------------------------------------------------------ */

export const AFTER_PAYMENT_JOB = 'orders.afterPayment';

/** ORDER -> ARTWORK -> issue v1 for every item -> PROOF (if Setting autoIssueProofs). */
export async function autoIssueProofsForOrder(orderId: string) {
  const order = await Order.findById(orderId).lean();
  if (!order || order.status !== 'ORDER' || order.paymentStatus !== 'paid') return { issued: 0, failed: 0, skipped: true };
  const enabled = await getSetting<boolean>('autoIssueProofs');
  if (enabled === false) return { issued: 0, failed: 0, skipped: true };

  await transition(orderId, 'ARTWORK', SYSTEM_ACTOR, 'Artwork stage started automatically after payment', { quiet: true });
  const items = await OrderItem.find({ order: orderId }).sort({ lineNumber: 1 }).lean();
  let issued = 0;
  const failures: string[] = [];
  for (const it of items) {
    if (it.proofState !== 'none') continue;
    try {
      await issueVersion({ itemId: String(it._id), actor: SYSTEM_ACTOR, syncOrder: false });
      issued++;
    } catch (err) {
      logger.error({ err, itemId: it._id }, 'Auto proof issue failed');
      failures.push(`line ${it.lineNumber}: ${(err as Error).message}`);
    }
  }
  const made = await syncOrderAfterProofIssue(orderId, SYSTEM_ACTOR);
  if (failures.length) {
    await notifyAdmins({
      type: 'system',
      title: `${order.orderNumber}: proof auto-issue needs attention`,
      message: `Some proofs could not be generated automatically (${failures.join('; ')}). Issue them from the order screen.`,
      link: `/admin/orders/${orderId}`,
      email: false,
    });
  }
  return { issued, failed: failures.length, transitions: made };
}

registerJob(
  AFTER_PAYMENT_JOB,
  async (payload: { orderId: string }) => {
    await autoIssueProofsForOrder(payload.orderId);
  },
  {
    // Paid orders still sitting in ORDER (e.g. the server restarted mid-way) are picked up again.
    recover: async () => {
      if ((await getSetting<boolean>('autoIssueProofs')) === false) return;
      const stuck = await Order.find({ status: 'ORDER', paymentStatus: 'paid' }).select('_id').lean();
      for (const o of stuck) enqueue(AFTER_PAYMENT_JOB, { orderId: String(o._id) });
    },
  },
);

/* ------------------------------------------------------------------ */
/* Customer decisions                                                  */
/* ------------------------------------------------------------------ */

async function loadDecisionContext(user: AuthUser, versionId: string) {
  const version = await ProofVersion.findById(toObjectId(versionId, 'Proof version'));
  if (!version) throw ApiError.notFound('Proof version');
  const proof = await Proof.findById(version.proof);
  if (!proof) throw ApiError.notFound('Proof version');
  assertOwnerOrAdmin(user, proof.customer, 'Proof version');
  const order = await Order.findById(version.order);
  if (!order) throw ApiError.notFound('Order');
  const item = await OrderItem.findById(version.orderItem);
  if (!item) throw ApiError.notFound('Order item');
  return { version, proof, order, item };
}

function assertDecidable(ctx: Awaited<ReturnType<typeof loadDecisionContext>>) {
  const { version, proof, order } = ctx;
  if (order.status !== 'PROOF' && order.status !== 'ARTWORK') {
    throw new ApiError(409, 'ORDER_NOT_AWAITING_APPROVAL', `The order is ${order.status}; proofs cannot be decided now`);
  }
  if (String(proof.latestVersion) !== String(version._id)) {
    throw new ApiError(409, 'VERSION_NOT_LATEST', `Proof v${version.version} has been replaced by a newer version`);
  }
  if (version.status !== 'pending') {
    throw new ApiError(409, 'VERSION_ALREADY_DECIDED', `Proof v${version.version} is already ${version.status}`);
  }
}

const clientMeta = (req?: Request) => ({ ip: req?.ip, userAgent: req?.headers['user-agent']?.slice(0, 500) });

export async function approveVersion(user: AuthUser, versionId: string, checksum: string, req?: Request) {
  if (user.role !== 'customer') {
    throw new ApiError(403, 'CUSTOMER_APPROVAL_REQUIRED', 'Only the customer who placed the order can approve a proof');
  }
  const ctx = await loadDecisionContext(user, versionId);
  assertDecidable(ctx);
  const { version, proof, order, item } = ctx;
  if (checksum !== version.checksum) {
    throw new ApiError(409, 'CHECKSUM_MISMATCH', 'This proof has changed since you opened it. Reload and review the latest version.');
  }
  // Tamper check: the stored snapshot must still hash to the stored checksum.
  if (proofChecksum(version.designSnapshot, version.csvJob) !== version.checksum) {
    logger.error({ versionId }, 'Proof version integrity check failed');
    throw new ApiError(409, 'PROOF_INTEGRITY_FAILED', 'Proof integrity check failed - please contact support');
  }

  const now = new Date();
  const { ip, userAgent } = clientMeta(req);
  let approvalId!: Types.ObjectId;
  await withTransaction(async (session) => {
    const v = await ProofVersion.findById(version._id).session(session);
    if (!v || v.status !== 'pending') throw new ApiError(409, 'VERSION_ALREADY_DECIDED', 'Proof already decided');
    v.status = 'approved';
    v.decidedAt = now;
    await v.save({ session });
    const [a] = await ProofApproval.create(
      [
        {
          proofVersion: v._id,
          proof: proof._id,
          order: order._id,
          version: v.version,
          approvedBy: user.id,
          approvedByName: user.name,
          approvedByEmail: user.email,
          approvedAt: now,
          method: 'customer',
          checksum: v.checksum,
          ip,
          userAgent,
        },
      ],
      { session },
    );
    approvalId = a._id;
    await Proof.updateOne({ _id: proof._id }, { $set: { status: 'approved', approvedVersion: v._id } }, { session });
    await OrderItem.updateOne({ _id: item._id }, { $set: { proofState: 'approved', approvedProofVersion: v._id } }, { session });
  });

  await audit({
    actor: user,
    action: 'proof.approved',
    entityType: 'ProofVersion',
    entityId: version._id,
    summary: `${order.orderNumber} line ${item.lineNumber}: proof v${version.version} approved by ${user.email}`,
    meta: { checksum, approvalId: String(approvalId), ip },
    req,
  });
  await notifyAdmins({
    type: 'proof_approved',
    title: `${order.orderNumber}: proof v${version.version} approved`,
    message: `${user.name} approved line ${item.lineNumber} (${item.productSnapshot?.name ?? 'item'}).`,
    link: `/admin/orders/${order._id}`,
    email: false,
  });
  await notify({
    userId: order.customer,
    type: 'proof_approved',
    title: `Proof approved - ${order.orderNumber}`,
    message: `Thanks! You approved proof v${version.version} for line ${item.lineNumber}. We'll take it from here.`,
    link: `/dashboard/orders/${order._id}`,
    email: false,
  });
  const readiness = await recomputeProductionReady(order._id);
  const approval = (await ProofApproval.findById(approvalId).lean())!;
  return { approval, productionReady: readiness.ready };
}

export async function requestChanges(user: AuthUser, versionId: string, message: string, req?: Request) {
  if (user.role !== 'customer') {
    throw new ApiError(403, 'CUSTOMER_ACTION', 'Change requests come from the customer; admins can comment or issue a new version');
  }
  const ctx = await loadDecisionContext(user, versionId);
  assertDecidable(ctx);
  const { version, proof, order, item } = ctx;
  const now = new Date();
  let requestId!: Types.ObjectId;
  await withTransaction(async (session) => {
    const v = await ProofVersion.findById(version._id).session(session);
    if (!v || v.status !== 'pending') throw new ApiError(409, 'VERSION_ALREADY_DECIDED', 'Proof already decided');
    v.status = 'changes_requested';
    v.decidedAt = now;
    await v.save({ session });
    const [cr] = await ProofChangeRequest.create(
      [
        {
          proofVersion: v._id,
          proof: proof._id,
          order: order._id,
          version: v.version,
          kind: 'change_request',
          author: user.id,
          authorRole: 'customer',
          authorName: user.name,
          message,
        },
      ],
      { session },
    );
    requestId = cr._id;
    await Proof.updateOne({ _id: proof._id }, { $set: { status: 'changes_requested' } }, { session });
    await OrderItem.updateOne({ _id: item._id }, { $set: { proofState: 'changes_requested' } }, { session });
  });

  if (order.status === 'PROOF') {
    await transition(order._id, 'ARTWORK', systemOnBehalfOf(user.id), `Customer requested changes on line ${item.lineNumber}`, { req });
  }
  await audit({
    actor: user,
    action: 'proof.changes_requested',
    entityType: 'ProofVersion',
    entityId: version._id,
    summary: `${order.orderNumber} line ${item.lineNumber}: changes requested on v${version.version}`,
    meta: { message: message.slice(0, 500) },
    req,
  });
  await notifyAdmins({
    type: 'proof_changes_requested',
    title: `${order.orderNumber}: changes requested (line ${item.lineNumber})`,
    message: `${user.name}: "${message.slice(0, 400)}"`,
    link: `/admin/orders/${order._id}`,
  });
  await recomputeProductionReady(order._id);
  return (await ProofChangeRequest.findById(requestId).lean())!;
}

export async function addComment(user: AuthUser, versionId: string, message: string) {
  const { version, proof, order, item } = await loadDecisionContext(user, versionId);
  const c = await ProofChangeRequest.create({
    proofVersion: version._id,
    proof: proof._id,
    order: order._id,
    version: version.version,
    kind: 'comment',
    author: user.id,
    authorRole: user.role,
    authorName: user.name,
    message,
  });
  const n = {
    type: 'system' as const,
    title: `${order.orderNumber}: new comment on proof v${version.version}`,
    message: `${user.name}: "${message.slice(0, 400)}"`,
  };
  if (user.role === 'admin') await notify({ ...n, userId: order.customer, link: `/dashboard/proofs/${proof._id}` });
  else await notifyAdmins({ ...n, link: `/admin/orders/${order._id}`, email: false });
  await audit({ actor: user, action: 'proof.comment', entityType: 'ProofVersion', entityId: version._id, summary: `Line ${item.lineNumber}` });
  return c.toObject();
}

/* ------------------------------------------------------------------ */
/* Read                                                                */
/* ------------------------------------------------------------------ */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type VersionLean = Record<string, any>;

/** Public shape of a version: signed URLs instead of storage refs, no raw snapshot. */
export async function versionDTO(v: VersionLean, downloadBase = 'proof') {
  const { files, designSnapshot: _omit, __v, ...rest } = v;
  return {
    ...rest,
    previewUrl: files?.previewPng?.key ? await signedUrl(files.previewPng) : undefined,
    proofPdfUrl: files?.proofPdf?.key ? await signedUrl(files.proofPdf, `${downloadBase}-v${v.version}.pdf`) : undefined,
  };
}

/** Signed preview URL of the latest version of each given proof id. */
export async function latestPreviewUrls(proofIds: unknown[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const proofs = await Proof.find({ _id: { $in: proofIds.filter(Boolean) } }).select('latestVersion').lean();
  const versions = await ProofVersion.find({ _id: { $in: proofs.map((p) => p.latestVersion).filter(Boolean) } })
    .select('files proof')
    .lean();
  for (const v of versions) {
    if (v.files?.previewPng?.key) out.set(String(v.proof), await signedUrl(v.files.previewPng));
  }
  return out;
}

export async function listProofs(
  user: AuthUser,
  query: { status?: (typeof PROOF_STATUSES)[number]; order?: string; page: number; limit: number },
) {
  const filter: Record<string, unknown> = scopeToOwner(user, {}, 'customer');
  if (query.status) filter.status = query.status;
  if (query.order) filter.order = toObjectId(query.order, 'Order');
  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    Proof.find(filter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .populate('order', 'orderNumber status')
      .populate('orderItem', 'lineNumber productSnapshot configuration proofState')
      .lean(),
    Proof.countDocuments(filter),
  ]);
  const previews = await latestPreviewUrls(rows.map((r) => r._id));
  const data = rows.map((r) => ({ ...r, latestPreviewUrl: previews.get(String(r._id)) }));
  return { data, meta: pageMeta(query.page, query.limit, total) };
}

export async function getProof(user: AuthUser, id: string) {
  const proof = await Proof.findById(toObjectId(id, 'Proof'))
    .populate('order', 'orderNumber status customer')
    .populate('orderItem', 'lineNumber productSnapshot configuration proofState csvJob')
    .lean();
  if (!proof) throw ApiError.notFound('Proof');
  assertOwnerOrAdmin(user, proof.customer, 'Proof');
  const orderNumber = (proof.order as unknown as { orderNumber?: string })?.orderNumber ?? 'order';
  const line = (proof.orderItem as unknown as { lineNumber?: number })?.lineNumber ?? 1;
  const [versions, approvals, comments] = await Promise.all([
    ProofVersion.find({ proof: proof._id }).sort({ version: -1 }).lean(),
    ProofApproval.find({ proof: proof._id }).sort({ approvedAt: 1 }).lean(),
    ProofChangeRequest.find({ proof: proof._id }).sort({ createdAt: 1 }).lean(),
  ]);
  return {
    ...proof,
    versions: await Promise.all(versions.map((v) => versionDTO(v, `${orderNumber}-L${line}-proof`))),
    approvals: approvals.map((a) => (user.role === 'admin' ? a : { ...a, userAgent: undefined })),
    comments: comments.map(({ author: _a, ...c }) => c),
  };
}

/** Items of an order -> proof ids (used by orders module for cleanup / detail). */
export const proofIdsForOrder = async (orderId: unknown) => (await Proof.find({ order: orderId }).select('_id').lean()).map((p) => p._id);
