import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, createUser, seedCatalogue, createOrder, payOrder, drainJobs } from './s3fixtures';
import { AuditLog, Notification, ProofVersion, User } from '../src/models';

type U = Awaited<ReturnType<typeof createUser>>;

describe('Admin console', () => {
  let customer: U;
  let admin: U;
  beforeAll(async () => {
    await seedCatalogue();
    customer = await createUser('customer', { company: 'Riverside Runners' });
    admin = await createUser('admin');
  });

  it('overview counts orders per status, revenue and recent orders', async () => {
    const q = await createOrder(customer.auth, customer.user._id);
    const paid = await createOrder(customer.auth, customer.user._id);
    await payOrder(paid);
    const res = await request(app).get('/api/v1/admin/overview').set(admin.auth);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.counts.QUOTE).toBeGreaterThanOrEqual(1);
    expect(d.counts.PROOF).toBeGreaterThanOrEqual(1);
    expect(d.counts.archived).toBe(0);
    expect(d.awaitingProof).toBeGreaterThanOrEqual(1);
    expect(d.revenue30d).toBe(paid.totals.total);
    expect(d.orders30d).toBe(1);
    expect(d.customers).toBeGreaterThanOrEqual(1);
    expect(d.recentOrders.map((o: { _id: string }) => o._id)).toEqual(expect.arrayContaining([q._id, paid._id]));
    expect(d.recentOrders[0].customer.email).toBeTruthy();
  });

  it('lists customers with order stats and shows customer detail', async () => {
    const res = await request(app).get('/api/v1/admin/customers?q=riverside').set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    const c = res.body.data[0];
    expect(c.email).toBe(customer.user.email);
    expect(c.stats.orders).toBe(2);
    expect(c.orderCount).toBe(2);
    expect(c.totalSpent).toBe(c.stats.totalSpent);
    expect(c.isActive).toBe(true);
    expect(c.createdAt).toBeTruthy();
    expect(c.stats.paidOrders).toBe(1);
    expect(c.stats.totalSpent).toBeGreaterThan(0);
    expect(c.passwordHash).toBeUndefined();
    const detail = await request(app).get(`/api/v1/admin/customers/${customer.user._id}`).set(admin.auth);
    expect(detail.body.data.customer.email).toBe(customer.user.email);
    expect(detail.body.data.orders).toHaveLength(2);
    expect(detail.body.data.stats.activeOrders).toBe(1);
  });

  it('activates/deactivates users and changes roles, but never self', async () => {
    const target = await createUser('customer');
    const off = await request(app).patch(`/api/v1/admin/users/${target.user._id}`).set(admin.auth).send({ isActive: false });
    expect(off.status).toBe(200);
    expect(off.body.data.isActive).toBe(false);
    expect((await request(app).get('/api/v1/auth/me').set(target.auth)).status).toBe(401);
    const promote = await request(app).patch(`/api/v1/admin/users/${target.user._id}`).set(admin.auth).send({ isActive: true, role: 'admin' });
    expect(promote.body.data.role).toBe('admin');
    const self = await request(app).patch(`/api/v1/admin/users/${admin.user._id}`).set(admin.auth).send({ role: 'customer' });
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe('CANNOT_MODIFY_SELF');
    expect((await User.findById(admin.user._id).lean())!.role).toBe('admin');
    const junk = await request(app).patch(`/api/v1/admin/users/${target.user._id}`).set(admin.auth).send({ email: 'x@y.z' });
    expect(junk.status).toBe(422);
  });

  it('reads and patches whitelisted settings only', async () => {
    const get = await request(app).get('/api/v1/admin/settings').set(admin.auth);
    expect(get.status).toBe(200);
    expect(get.body.data).toMatchObject({ proofWatermark: expect.any(String), autoIssueProofs: true, invoicePrefix: 'INV' });
    const patch = await request(app).patch('/api/v1/admin/settings').set(admin.auth).send({ proofWatermark: 'DRAFT ONLY', businessName: 'DH Print' });
    expect(patch.status).toBe(200);
    expect(patch.body.data.proofWatermark).toBe('DRAFT ONLY');
    const bad = await request(app).patch('/api/v1/admin/settings').set(admin.auth).send({ jwtSecret: 'x' });
    expect(bad.status).toBe(422);
    const badType = await request(app).patch('/api/v1/admin/settings').set(admin.auth).send({ autoIssueProofs: 'yes' });
    expect(badType.status).toBe(422);
    await request(app).patch('/api/v1/admin/settings').set(admin.auth).send({ proofWatermark: 'PROOF - NOT FOR PRINT' });
  });

  it('audit log lists actions with actor details', async () => {
    const res = await request(app).get('/api/v1/admin/audit-logs?action=settings').set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    expect(res.body.data[0].actor.email).toBe(admin.user.email);
    expect(res.body.meta.total).toBe(res.body.data.length);
    expect(await AuditLog.countDocuments({ action: 'order.created' })).toBeGreaterThanOrEqual(2);
  });

  it('admin status change notes reach the customer notification', async () => {
    const o = await createOrder(customer.auth, customer.user._id);
    await payOrder(o);
    const v = (await ProofVersion.findOne({ order: o._id }).lean())!;
    await request(app).post(`/api/v1/proofs/versions/${v._id}/approve`).set(customer.auth).send({ checksum: v.checksum });
    await drainJobs();
    const res = await request(app).patch(`/api/v1/admin/orders/${o._id}/status`).set(admin.auth).send({ to: 'PRODUCTION', note: 'Running Thursday' });
    expect(res.status).toBe(200);
    const n = await Notification.findOne({ user: customer.user._id, 'meta.orderId': o._id, 'meta.to': 'PRODUCTION' }).lean();
    expect(n!.message).toContain('Running Thursday');
    await drainJobs();
  });

  it('notifications: list, unread count, mark read, read all (own only)', async () => {
    const count = await request(app).get('/api/v1/notifications/unread-count').set(customer.auth);
    expect(count.body.data.count).toBeGreaterThan(0);
    const list = await request(app).get('/api/v1/notifications?unread=true').set(customer.auth);
    const first = list.body.data[0];
    expect(first.email).toBeUndefined();
    const other = await createUser('customer');
    expect((await request(app).patch(`/api/v1/notifications/${first._id}/read`).set(other.auth)).status).toBe(404);
    const read = await request(app).patch(`/api/v1/notifications/${first._id}/read`).set(customer.auth);
    expect(read.body.data.readAt).toBeTruthy();
    await request(app).post('/api/v1/notifications/read-all').set(customer.auth);
    expect((await request(app).get('/api/v1/notifications/unread-count').set(customer.auth)).body.data.count).toBe(0);
  });
});
