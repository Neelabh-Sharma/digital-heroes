import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, createUser, seedCatalogue, createOrder, payOrder, drainJobs, makeDesign } from './s3fixtures';
import { Order, OrderItem, Proof, ProofApproval, ProofChangeRequest, ProofVersion } from '../src/models';
import { proofChecksum } from '../src/services/proof.service';

type U = Awaited<ReturnType<typeof createUser>>;

async function paidOrderWithProof(customer: U) {
  const order = await createOrder(customer.auth, customer.user._id);
  await payOrder(order);
  const item = (await OrderItem.findOne({ order: order._id }).lean())!;
  return { order, item, proofId: String(item.proof) };
}

describe('Proofs & approvals', () => {
  let customer: U;
  let admin: U;
  beforeAll(async () => {
    await seedCatalogue();
    customer = await createUser('customer');
    admin = await createUser('admin');
  });

  it('exposes proof detail with signed URLs and a checksum covering the snapshot', async () => {
    const { proofId, item } = await paidOrderWithProof(customer);
    const res = await request(app).get(`/api/v1/proofs/${proofId}`).set(customer.auth);
    expect(res.status).toBe(200);
    const v1 = res.body.data.versions[0];
    expect(v1.version).toBe(1);
    expect(v1.status).toBe('pending');
    expect(v1.checksum).toBe(proofChecksum(item.designSnapshot, item.csvJob));
    expect(v1.previewUrl).toMatch(/^\/api\/v1\/files\/local\?bucket=proofs/);
    expect(v1.proofPdfUrl).toMatch(/bucket=proofs/);
    expect(v1.files).toBeUndefined();
    expect(v1.designSnapshot).toBeUndefined();
    const png = await request(app).get(v1.previewUrl);
    expect(png.status).toBe(200);
    expect(png.headers['content-type']).toBe('image/png');
    const list = await request(app).get('/api/v1/proofs?status=awaiting_customer').set(customer.auth);
    expect(list.body.data.some((p: { _id: string }) => p._id === proofId)).toBe(true);
  });

  it('issues v2, superseding the pending v1', async () => {
    const { proofId, item } = await paidOrderWithProof(customer);
    const v2 = await request(app).post(`/api/v1/proofs/items/${item._id}/versions`).set(admin.auth).send({ notes: 'Tightened kerning' });
    expect(v2.status).toBe(201);
    expect(v2.body.data.version).toBe(2);
    expect(v2.body.data.status).toBe('pending');
    const versions = await ProofVersion.find({ proof: proofId }).sort({ version: 1 }).lean();
    expect(versions.map((v) => v.status)).toEqual(['superseded', 'pending']);
    expect(String(versions[0].supersededBy)).toBe(String(versions[1]._id));
    // Customers cannot issue versions
    const forbidden = await request(app).post(`/api/v1/proofs/items/${item._id}/versions`).set(customer.auth).send({});
    expect(forbidden.status).toBe(403);
    // Approving the superseded v1 is refused
    const old = await request(app).post(`/api/v1/proofs/versions/${versions[0]._id}/approve`).set(customer.auth).send({ checksum: versions[0].checksum });
    expect(old.status).toBe(409);
    expect(old.body.error.code).toBe('VERSION_NOT_LATEST');
  });

  it('approved versions are immutable at the model level', async () => {
    const { proofId } = await paidOrderWithProof(customer);
    const v = (await ProofVersion.findOne({ proof: proofId }))!;
    const ok = await request(app).post(`/api/v1/proofs/versions/${v._id}/approve`).set(customer.auth).send({ checksum: v.checksum });
    expect(ok.status).toBe(200);
    const doc = (await ProofVersion.findById(v._id))!;
    doc.set('designSnapshot', { hacked: true });
    await expect(doc.save()).rejects.toThrow(/immutable/);
    const doc2 = (await ProofVersion.findById(v._id))!;
    doc2.status = 'changes_requested';
    await expect(doc2.save()).rejects.toThrow(/already decided/);
    await expect(ProofVersion.updateOne({ _id: v._id }, { $set: { checksum: 'x' } })).rejects.toThrow(/immutable/);
    await expect(ProofVersion.findOneAndUpdate({ _id: v._id }, { 'files.previewPng.key': 'x' })).rejects.toThrow(/immutable/);
    await expect(ProofVersion.deleteOne({ _id: v._id })).rejects.toThrow(/cannot be deleted/);
    expect((await ProofVersion.findById(v._id).lean())!.status).toBe('approved');
  });

  it('rejects approval with a wrong checksum and by non-owners / admins', async () => {
    const { proofId } = await paidOrderWithProof(customer);
    const v = (await ProofVersion.findOne({ proof: proofId }).lean())!;
    const wrong = await request(app).post(`/api/v1/proofs/versions/${v._id}/approve`).set(customer.auth).send({ checksum: 'deadbeef'.repeat(8) });
    expect(wrong.status).toBe(409);
    expect(wrong.body.error.code).toBe('CHECKSUM_MISMATCH');
    const other = await createUser('customer');
    const foreign = await request(app).post(`/api/v1/proofs/versions/${v._id}/approve`).set(other.auth).send({ checksum: v.checksum });
    expect(foreign.status).toBe(404);
    const byAdmin = await request(app).post(`/api/v1/proofs/versions/${v._id}/approve`).set(admin.auth).send({ checksum: v.checksum });
    expect(byAdmin.status).toBe(403);
    expect((await ProofVersion.findById(v._id).lean())!.status).toBe('pending');
  });

  it('records the approval identity, timestamp, ip and user agent; unlocks production', async () => {
    const { proofId, order, item } = await paidOrderWithProof(customer);
    const v = (await ProofVersion.findOne({ proof: proofId }).lean())!;
    const before = Date.now();
    const res = await request(app)
      .post(`/api/v1/proofs/versions/${v._id}/approve`)
      .set(customer.auth)
      .set('User-Agent', 'ProofTester/1.0')
      .send({ checksum: v.checksum });
    expect(res.status).toBe(200);
    expect(res.body.data.productionReady).toBe(true);
    const a = (await ProofApproval.findOne({ proofVersion: v._id }).lean())!;
    expect(a.approvedByEmail).toBe(customer.user.email);
    expect(a.approvedByName).toBe(customer.user.name);
    expect(String(a.approvedBy)).toBe(String(customer.user._id));
    expect(a.method).toBe('customer');
    expect(a.checksum).toBe(v.checksum);
    expect(a.userAgent).toBe('ProofTester/1.0');
    expect(a.ip).toBeTruthy();
    expect(new Date(a.approvedAt!).getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect((await OrderItem.findById(item._id).lean())!.proofState).toBe('approved');
    expect((await Order.findById(order._id).lean())!.productionReady).toBe(true);
    // double approval refused
    const again = await request(app).post(`/api/v1/proofs/versions/${v._id}/approve`).set(customer.auth).send({ checksum: v.checksum });
    expect(again.status).toBe(409);
    await drainJobs(); // production generation runs in the background; failures are logged, never thrown
    const { ProductionFile } = await import('../src/models');
    const files = await ProductionFile.find({ orderItem: item._id }).lean();
    expect(files.map((f) => f.kind)).toEqual(expect.arrayContaining(['print_pdf']));
    expect(files.every((f) => String(f.proofVersion) === String(v._id))).toBe(true);
    const detail = await request(app).get(`/api/v1/proofs/${proofId}`).set(customer.auth);
    expect(detail.body.data.approvals).toHaveLength(1);
    expect(detail.body.data.approvals[0].userAgent).toBeUndefined();
  });

  it('change request -> item changes_requested, order back to ARTWORK; new version -> PROOF', async () => {
    const { proofId, order, item } = await paidOrderWithProof(customer);
    const v1 = (await ProofVersion.findOne({ proof: proofId }).lean())!;
    const res = await request(app).post(`/api/v1/proofs/versions/${v1._id}/request-changes`).set(customer.auth).send({ message: 'Please make the text bigger' });
    expect(res.status).toBe(201);
    expect((await OrderItem.findById(item._id).lean())!.proofState).toBe('changes_requested');
    expect((await Proof.findById(proofId).lean())!.status).toBe('changes_requested');
    let o = (await Order.findById(order._id).lean())!;
    expect(o.status).toBe('ARTWORK');
    expect(o.statusHistory.at(-1)).toMatchObject({ from: 'PROOF', to: 'ARTWORK', byRole: 'system' });
    expect((await ProofVersion.findById(v1._id).lean())!.status).toBe('changes_requested');

    // Customer supplies revised artwork -> v2 issued automatically, order back to PROOF
    const design = await makeDesign(customer.user._id, 'custom-vinyl-stickers', 'BIGGER TEXT');
    const rev = await request(app).patch(`/api/v1/orders/${order._id}/items/${item._id}/artwork`).set(customer.auth).send({ designId: String(design._id) });
    expect(rev.status).toBe(200);
    expect(rev.body.data.proofVersion.version).toBe(2);
    o = (await Order.findById(order._id).lean())!;
    expect(o.status).toBe('PROOF');
    const cr = (await ProofChangeRequest.findById(res.body.data._id).lean())!;
    expect(cr.status).toBe('resolved');
    expect(String(cr.resolvedByVersion)).toBe(String(rev.body.data.proofVersion._id));
    const v2 = (await ProofVersion.findById(rev.body.data.proofVersion._id).lean())!;
    expect(v2.createdByRole).toBe('customer');
    expect((v2.designSnapshot as { elements: { text: string }[] }).elements[0].text).toBe('BIGGER TEXT');

    // comments from both sides
    const c1 = await request(app).post(`/api/v1/proofs/versions/${v2._id}/comments`).set(admin.auth).send({ message: 'Updated as requested' });
    expect(c1.status).toBe(201);
    const c2 = await request(app).post(`/api/v1/proofs/versions/${v2._id}/comments`).set(customer.auth).send({ message: 'Looks great' });
    expect(c2.status).toBe(201);
    const detail = await request(app).get(`/api/v1/proofs/${proofId}`).set(customer.auth);
    expect(detail.body.data.comments.map((c: { kind: string }) => c.kind)).toEqual(['change_request', 'comment', 'comment']);
  });

  it('an approved version is never silently replaced', async () => {
    const { proofId, order, item } = await paidOrderWithProof(customer);
    const v1 = (await ProofVersion.findOne({ proof: proofId }).lean())!;
    await request(app).post(`/api/v1/proofs/versions/${v1._id}/approve`).set(customer.auth).send({ checksum: v1.checksum });

    const plain = await request(app).post(`/api/v1/proofs/items/${item._id}/versions`).set(admin.auth).send({});
    expect(plain.status).toBe(409);
    expect(plain.body.error.code).toBe('PROOF_ALREADY_APPROVED');
    const noReason = await request(app).post(`/api/v1/proofs/items/${item._id}/versions`).set(admin.auth).send({ supersedeApproved: true });
    expect(noReason.status).toBe(422);
    // Customer cannot change approved artwork either
    const design = await makeDesign(customer.user._id);
    const rev = await request(app).patch(`/api/v1/orders/${order._id}/items/${item._id}/artwork`).set(customer.auth).send({ designId: String(design._id) });
    expect(rev.status).toBe(409);

    const explicit = await request(app)
      .post(`/api/v1/proofs/items/${item._id}/versions`)
      .set(admin.auth)
      .send({ supersedeApproved: true, reason: 'Customer phoned to fix a typo' });
    expect(explicit.status).toBe(201);
    const old = (await ProofVersion.findById(v1._id).lean())!;
    expect(old.status).toBe('approved'); // stays approved & immutable
    expect(String(old.supersededBy)).toBe(String(explicit.body.data._id));
    expect(old.supersedeReason).toBe('Customer phoned to fix a typo');
    expect(await ProofApproval.countDocuments({ proofVersion: v1._id })).toBe(1);
    const proof = (await Proof.findById(proofId).lean())!;
    expect(proof.status).toBe('awaiting_customer');
    expect(proof.approvedVersion).toBeFalsy();
    expect((await OrderItem.findById(item._id).lean())!.proofState).toBe('pending');
    expect((await Order.findById(order._id).lean())!.productionReady).toBe(false);
  });
});
