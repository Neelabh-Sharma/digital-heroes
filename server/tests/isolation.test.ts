import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, createUser, seedCatalogue, createOrder, payOrder, makeDesign } from './s3fixtures';
import { Invoice, OrderItem, ProofVersion } from '../src/models';

type U = Awaited<ReturnType<typeof createUser>>;

describe('Customer data isolation', () => {
  let a: U;
  let b: U;
  let admin: U;
  let order: { _id: string; totals: { total: number }; currency: string };
  let itemId: string;
  let proofId: string;
  let versionId: string;
  let checksum: string;
  let invoiceId: string;

  beforeAll(async () => {
    await seedCatalogue();
    a = await createUser('customer');
    b = await createUser('customer');
    admin = await createUser('admin');
    order = await createOrder(a.auth, a.user._id);
    await payOrder(order);
    const item = (await OrderItem.findOne({ order: order._id }).lean())!;
    itemId = String(item._id);
    proofId = String(item.proof);
    const v = (await ProofVersion.findOne({ proof: item.proof }).lean())!;
    versionId = String(v._id);
    checksum = v.checksum;
    invoiceId = String((await Invoice.findOne({ order: order._id }).lean())!._id);
  });

  it("customer B gets 404 on A's order, proof, invoice and payment status", async () => {
    const get = (url: string) => request(app).get(url).set(b.auth);
    for (const url of [
      `/api/v1/orders/${order._id}`,
      `/api/v1/proofs/${proofId}`,
      `/api/v1/invoices/${invoiceId}`,
      `/api/v1/invoices/${invoiceId}/download`,
      `/api/v1/payments/orders/${order._id}/status`,
    ]) {
      const res = await get(url);
      expect(res.status, url).toBe(404);
    }
    const lists = await Promise.all([get('/api/v1/orders'), get('/api/v1/proofs'), get('/api/v1/invoices'), get('/api/v1/notifications')]);
    for (const l of lists) expect(l.body.data).toEqual([]);
  });

  it("customer B cannot act on A's order or proof", async () => {
    const post = (url: string, body: object = {}) => request(app).post(url).set(b.auth).send(body);
    expect((await post(`/api/v1/orders/${order._id}/cancel`)).status).toBe(404);
    expect((await post(`/api/v1/orders/${order._id}/reorder`)).status).toBe(404);
    expect((await post(`/api/v1/proofs/versions/${versionId}/approve`, { checksum })).status).toBe(404);
    expect((await post(`/api/v1/proofs/versions/${versionId}/request-changes`, { message: 'x' })).status).toBe(404);
    expect((await post(`/api/v1/proofs/versions/${versionId}/comments`, { message: 'x' })).status).toBe(404);
    expect((await post('/api/v1/payments/checkout-session', { orderId: order._id })).status).toBe(404);
    const design = await makeDesign(b.user._id);
    const rev = await request(app).patch(`/api/v1/orders/${order._id}/items/${itemId}/artwork`).set(b.auth).send({ designId: String(design._id) });
    expect(rev.status).toBe(404);
    // and A cannot use B's design on A's own order (design-linked data)
    const revA = await request(app).patch(`/api/v1/orders/${order._id}/items/${itemId}/artwork`).set(a.auth).send({ designId: String(design._id) });
    expect(revA.status).toBe(404);
  });

  it('owner and admin can read the records', async () => {
    expect((await request(app).get(`/api/v1/orders/${order._id}`).set(a.auth)).status).toBe(200);
    expect((await request(app).get(`/api/v1/proofs/${proofId}`).set(admin.auth)).status).toBe(200);
    expect((await request(app).get(`/api/v1/invoices/${invoiceId}`).set(admin.auth)).status).toBe(200);
  });

  it('admin-only endpoints return 403 for customers and 401 anonymously', async () => {
    const endpoints: [string, string][] = [
      ['get', '/api/v1/admin/overview'],
      ['get', '/api/v1/admin/customers'],
      ['get', `/api/v1/admin/customers/${a.user._id}`],
      ['patch', `/api/v1/admin/users/${b.user._id}`],
      ['get', '/api/v1/admin/settings'],
      ['patch', '/api/v1/admin/settings'],
      ['get', '/api/v1/admin/audit-logs'],
      ['patch', `/api/v1/admin/orders/${order._id}/status`],
      ['post', `/api/v1/admin/orders/${order._id}/archive`],
      ['get', '/api/v1/reports/summary'],
      ['get', '/api/v1/reports/xero-export.csv'],
      ['post', `/api/v1/proofs/items/${itemId}/versions`],
    ];
    for (const [method, url] of endpoints) {
      const res = await (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url).set(a.auth).send({});
      expect(res.status, `${method} ${url}`).toBe(403);
      const anon = await (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url).send({});
      expect(anon.status, `anon ${method} ${url}`).toBe(401);
    }
  });

  it('customer responses never include production file references', async () => {
    const res = await request(app).get(`/api/v1/orders/${order._id}`).set(a.auth);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/bucket=production/);
    expect(text).not.toMatch(/"production"/);
    const proof = await request(app).get(`/api/v1/proofs/${proofId}`).set(a.auth);
    expect(JSON.stringify(proof.body)).not.toMatch(/"key":/);
  });
});
