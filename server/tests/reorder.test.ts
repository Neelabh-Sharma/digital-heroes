import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, createUser, seedCatalogue, createOrder, payOrder, drainJobs, makeDesign, product } from './s3fixtures';
import { Order, OrderItem, Product, ProofApproval, ProofVersion } from '../src/models';
import { quote } from '../src/services/pricing.service';

type U = Awaited<ReturnType<typeof createUser>>;

describe('One-click reorder', () => {
  let customer: U;
  let admin: U;
  beforeAll(async () => {
    await seedCatalogue();
    customer = await createUser('customer');
    admin = await createUser('admin');
  });

  /** Paid order whose v1 was approved by the customer, then (optionally) edited design afterwards. */
  async function approvedOrder(text = 'ORIGINAL ART') {
    const order = await createOrder(customer.auth, customer.user._id, { text, quantity: 120 });
    await payOrder(order);
    const v = (await ProofVersion.findOne({ order: order._id }).lean())!;
    const res = await request(app).post(`/api/v1/proofs/versions/${v._id}/approve`).set(customer.auth).send({ checksum: v.checksum });
    expect(res.status).toBe(200);
    await drainJobs();
    return { order, version: v, approvalId: res.body.data.approval._id as string };
  }

  it('clones configuration + APPROVED artwork, re-prices with current pricing and starts at QUOTE', async () => {
    const { order, version } = await approvedOrder();
    const srcItem = (await OrderItem.findOne({ order: order._id }).lean())!;
    // The customer later edits the saved design - the reorder must still use the approved snapshot.
    const { Design } = await import('../src/models');
    await Design.updateOne({ _id: srcItem.design }, { $set: { 'elements.0.text': 'EDITED LATER' } });
    // Prices went up since the first order
    const p = await product();
    await Product.updateOne({ _id: p._id }, { $set: { 'pricing.baseUnitPrice': 900 } });
    try {
      const res = await request(app).post(`/api/v1/orders/${order._id}/reorder`).set(customer.auth);
      expect(res.status).toBe(201);
      const n = res.body.data;
      expect(n.status).toBe('QUOTE');
      expect(n.orderNumber).not.toBe(order.orderNumber);
      expect(n.reorderOf).toBe(order._id);
      const item = n.items[0];
      expect(item.reorderOfItem).toBe(String(srcItem._id));
      expect(item.configuration).toMatchObject({ widthMm: 50, heightMm: 50, quantity: 120, material: String(srcItem.configuration!.material) });
      expect(item.designSnapshot).toEqual(version.designSnapshot);
      expect(item.designSnapshot.elements[0].text).toBe('ORIGINAL ART');
      const fresh = await quote({
        productId: String(p._id),
        widthMm: 50,
        heightMm: 50,
        quantity: 120,
        materialId: String(srcItem.configuration!.material),
        finishId: String(srcItem.configuration!.finish),
      });
      expect(n.totals.total).toBe(fresh.total);
      expect(n.totals.total).toBeGreaterThan(order.totals.total);
    } finally {
      await Product.updateOne({ _id: p._id }, { $set: { 'pricing.baseUnitPrice': 400 } });
    }
  });

  it('after payment, proof v1 is auto-approved as reorder_carryover pointing at the original approval', async () => {
    const { order, approvalId } = await approvedOrder('CARRY ME');
    const re = (await request(app).post(`/api/v1/orders/${order._id}/reorder`).set(customer.auth)).body.data;
    await payOrder(re);
    const o = (await Order.findById(re._id).lean())!;
    expect(o.status).toBe('PROOF');
    expect(o.productionReady).toBe(true);
    const item = (await OrderItem.findOne({ order: re._id }).lean())!;
    expect(item.proofState).toBe('approved');
    const v1 = (await ProofVersion.findById(item.approvedProofVersion).lean())!;
    expect(v1.version).toBe(1);
    expect(v1.status).toBe('approved');
    const carried = (await ProofApproval.findOne({ proofVersion: v1._id }).lean())!;
    expect(carried.method).toBe('reorder_carryover');
    expect(String(carried.carriedFrom)).toBe(approvalId);
    expect(String(carried.approvedBy)).toBe(String(customer.user._id));
    expect(carried.checksum).toBe(v1.checksum);
    expect(carried.statement).toContain(order.orderNumber);

    // A reorder of the reorder still points at the ROOT customer approval.
    const re2 = (await request(app).post(`/api/v1/orders/${re._id}/reorder`).set(customer.auth)).body.data;
    await payOrder(re2);
    const item2 = (await OrderItem.findOne({ order: re2._id }).lean())!;
    const a2 = (await ProofApproval.findOne({ proofVersion: item2.approvedProofVersion }).lean())!;
    expect(String(a2.carriedFrom)).toBe(approvalId);
    // Admin can move it straight to production
    const prod = await request(app).patch(`/api/v1/admin/orders/${re2._id}/status`).set(admin.auth).send({ to: 'PRODUCTION' });
    expect(prod.status).toBe(200);
    await drainJobs();
  });

  it('revised artwork on a reorder needs a fresh customer approval', async () => {
    const { order } = await approvedOrder('WILL CHANGE');
    const re = (await request(app).post(`/api/v1/orders/${order._id}/reorder`).set(customer.auth)).body.data;
    const design = await makeDesign(customer.user._id, 'custom-vinyl-stickers', 'NEW ART');
    const rev = await request(app).patch(`/api/v1/orders/${re._id}/items/${re.items[0]._id}/artwork`).set(customer.auth).send({ designId: String(design._id) });
    expect(rev.status).toBe(200);
    expect(rev.body.data.proofVersion).toBeNull(); // QUOTE: proofs come after payment
    await payOrder(re);
    const item = (await OrderItem.findOne({ order: re._id }).lean())!;
    expect(item.proofState).toBe('pending');
    expect(await ProofApproval.countDocuments({ order: re._id })).toBe(0);
  });

  it('only paid, own orders can be reordered', async () => {
    const quoteOnly = await createOrder(customer.auth, customer.user._id);
    const r1 = await request(app).post(`/api/v1/orders/${quoteOnly._id}/reorder`).set(customer.auth);
    expect(r1.status).toBe(409);
    const { order } = await approvedOrder('MINE');
    const stranger = await createUser('customer');
    const r2 = await request(app).post(`/api/v1/orders/${order._id}/reorder`).set(stranger.auth);
    expect(r2.status).toBe(404);
  });
});

describe('Variable-data (CSV) items', () => {
  beforeAll(seedCatalogue);
  it('attaches the CSV job, proofs with sample row variables, and a reorder clones the job with carried approval', async () => {
    const { createCsvJob, updateMapping } = await import('../src/services/csv.service');
    const { CSVJob, ProductionFile } = await import('../src/models');
    const cust = await createUser('customer');
    const auth = { id: String(cust.user._id), role: 'customer' as const, email: cust.user.email, name: cust.user.name };
    const design = await makeDesign(cust.user._id, 'running-race-bibs', '{{bib}} {{name}}');
    const csv = Buffer.from('bib,name\n101,ASHA\n102,RAVI\n103,MEERA\n');
    const job = await createCsvJob(auth, { buffer: csv, originalName: 'runners.csv' }, String(design._id));
    const mapped = await updateMapping(auth, String(job._id), { mapping: { bib: 'bib', name: 'name' }, uniqueColumn: 'bib' });
    expect(mapped.status).toBe('validated');

    const p = await product('running-race-bibs');
    const res = await request(app)
      .post('/api/v1/orders')
      .set(cust.auth)
      .send({ items: [{ productId: String(p._id), widthMm: 50, heightMm: 50, quantity: 3, designId: String(design._id), csvJobId: String(job._id) }] });
    expect(res.status).toBe(201);
    const order = res.body.data;
    expect(order.items[0].csvJob).toBe(String(job._id));
    expect(String((await CSVJob.findById(job._id).lean())!.orderItem)).toBe(order.items[0]._id);

    await payOrder(order);
    const v1 = (await ProofVersion.findOne({ order: order._id }).lean())!;
    expect(v1.source).toBe('csv');
    expect(String(v1.csvJob)).toBe(String(job._id));
    const ok = await request(app).post(`/api/v1/proofs/versions/${v1._id}/approve`).set(cust.auth).send({ checksum: v1.checksum });
    expect(ok.status).toBe(200);
    await drainJobs();
    const kinds = (await ProductionFile.find({ order: order._id }).lean()).map((f) => f.kind);
    expect(kinds).toEqual(expect.arrayContaining(['print_pdf']));

    const re = await request(app).post(`/api/v1/orders/${order._id}/reorder`).set(cust.auth);
    expect(re.status).toBe(201);
    const newJob = re.body.data.items[0].csvJob;
    expect(newJob).toBeTruthy();
    expect(newJob).not.toBe(String(job._id));
    await payOrder(re.body.data);
    const item = (await OrderItem.findOne({ order: re.body.data._id }).lean())!;
    expect(item.proofState).toBe('approved');
    const carried = (await ProofApproval.findOne({ proofVersion: item.approvedProofVersion }).lean())!;
    expect(carried.method).toBe('reorder_carryover');
    await drainJobs();
  });
});
