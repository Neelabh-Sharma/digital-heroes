import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, createUser, seedCatalogue, createOrder, payOrder, drainJobs, orderBody } from './s3fixtures';
import { AuditLog, Notification, Order, OrderItem, ProofVersion, Setting } from '../src/models';
import { allowedTransitions, transition, SYSTEM_ACTOR, TRANSITIONS } from '../src/services/pipeline.service';

type U = Awaited<ReturnType<typeof createUser>>;

describe('Production pipeline', () => {
  let customer: U;
  let admin: U;
  beforeAll(async () => {
    await seedCatalogue();
    customer = await createUser('customer');
    admin = await createUser('admin');
  });

  const setStatus = (id: string, to: string, who: U = admin, note?: string) =>
    request(app).patch(`/api/v1/admin/orders/${id}/status`).set(who.auth).send({ to, note });

  it('has an explicit transition map with terminal COMPLETED/CANCELLED', () => {
    expect(TRANSITIONS.COMPLETED).toEqual([]);
    expect(TRANSITIONS.CANCELLED).toEqual([]);
    expect(TRANSITIONS.QUOTE.find((r) => r.to === 'ORDER')!.roles).toEqual(['system']);
    expect(allowedTransitions({ status: 'PROOF', productionReady: false, paymentStatus: 'paid' }, 'admin')).toEqual(['ARTWORK', 'CANCELLED']);
    expect(allowedTransitions({ status: 'PROOF', productionReady: true, paymentStatus: 'paid' }, 'admin')).toEqual(['ARTWORK', 'PRODUCTION', 'CANCELLED']);
    expect(allowedTransitions({ status: 'QUOTE', paymentStatus: 'unpaid' }, 'customer')).toEqual(['CANCELLED']);
  });

  it('rejects illegal transitions and never lets an admin mark an order paid', async () => {
    const order = await createOrder(customer.auth, customer.user._id);
    const toOrder = await setStatus(order._id, 'ORDER');
    expect(toOrder.status).toBe(403);
    expect(toOrder.body.error.code).toBe('TRANSITION_FORBIDDEN');
    const skip = await setStatus(order._id, 'PRODUCTION');
    expect(skip.status).toBe(409);
    expect(skip.body.error.code).toBe('ILLEGAL_TRANSITION');
    const complete = await setStatus(order._id, 'COMPLETED');
    expect(complete.status).toBe(409);
    // even the system cannot move an UNPAID quote to ORDER
    await expect(transition(order._id, 'ORDER', SYSTEM_ACTOR)).rejects.toMatchObject({ code: 'PAYMENT_REQUIRED' });
    expect((await Order.findById(order._id).lean())!.status).toBe('QUOTE');
  });

  it('customers cannot change status (admin endpoint 403) or cancel paid orders', async () => {
    const order = await createOrder(customer.auth, customer.user._id);
    const res = await setStatus(order._id, 'CANCELLED', customer);
    expect(res.status).toBe(403);
    await payOrder(order);
    const cancel = await request(app).post(`/api/v1/orders/${order._id}/cancel`).set(customer.auth).send({});
    expect(cancel.status).toBe(409);
    expect((await Order.findById(order._id).lean())!.status).toBe('PROOF');
  });

  it('PROOF -> PRODUCTION is blocked until every item is approved; then runs to COMPLETED and archive', async () => {
    const body = await orderBody(customer.user._id, { text: 'LINE ONE' });
    const second = await orderBody(customer.user._id, { text: 'LINE TWO', quantity: 60 });
    const created = await request(app).post('/api/v1/orders').set(customer.auth).send({ ...body, items: [...body.items, ...second.items] });
    const order = created.body.data;
    await payOrder(order);
    expect((await Order.findById(order._id).lean())!.status).toBe('PROOF');

    const blocked = await setStatus(order._id, 'PRODUCTION');
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('PRODUCTION_NOT_READY');

    const versions = await ProofVersion.find({ order: order._id }).sort({ createdAt: 1 }).lean();
    expect(versions).toHaveLength(2);
    await request(app).post(`/api/v1/proofs/versions/${versions[0]._id}/approve`).set(customer.auth).send({ checksum: versions[0].checksum });
    const stillBlocked = await setStatus(order._id, 'PRODUCTION');
    expect(stillBlocked.body.error.code).toBe('PRODUCTION_NOT_READY');
    expect((await Order.findById(order._id).lean())!.productionReady).toBe(false);

    await request(app).post(`/api/v1/proofs/versions/${versions[1]._id}/approve`).set(customer.auth).send({ checksum: versions[1].checksum });
    await drainJobs();
    expect((await Order.findById(order._id).lean())!.productionReady).toBe(true);

    const archiveEarly = await request(app).post(`/api/v1/admin/orders/${order._id}/archive`).set(admin.auth);
    expect(archiveEarly.status).toBe(409);

    const prod = await setStatus(order._id, 'PRODUCTION', admin, 'Scheduled on press 2');
    expect(prod.status).toBe(200);
    expect(prod.body.data.status).toBe('PRODUCTION');
    expect(prod.body.data.allowedTransitions).toEqual(['COMPLETED', 'CANCELLED']);
    await drainJobs();
    const done = await setStatus(order._id, 'COMPLETED');
    expect(done.status).toBe(200);
    expect(done.body.data.completedAt).toBeTruthy();
    expect((await setStatus(order._id, 'CANCELLED')).status).toBe(409);

    const o = (await Order.findById(order._id).lean())!;
    expect(o.statusHistory.map((h) => h.to)).toEqual(['QUOTE', 'ORDER', 'ARTWORK', 'PROOF', 'PRODUCTION', 'COMPLETED']);
    expect(o.statusHistory.find((h) => h.to === 'PRODUCTION')).toMatchObject({ byRole: 'admin', note: 'Scheduled on press 2' });
    expect(await AuditLog.countDocuments({ entityId: o._id, action: 'order.status_changed' })).toBe(5);
    const completed = await Notification.findOne({ user: customer.user._id, type: 'order_completed', 'meta.orderId': order._id }).lean();
    expect(completed).toBeTruthy();
    expect(completed!.email?.status).toBe('logged');

    const arch = await request(app).post(`/api/v1/admin/orders/${order._id}/archive`).set(admin.auth);
    expect(arch.status).toBe(200);
    expect(arch.body.data.archivedAt).toBeTruthy();
    const listed = await request(app).get('/api/v1/orders').set(admin.auth);
    expect(listed.body.data.some((x: { _id: string }) => x._id === order._id)).toBe(false);
    const archived = await request(app).get('/api/v1/orders?archived=true').set(admin.auth);
    expect(archived.body.data.some((x: { _id: string }) => x._id === order._id)).toBe(true);
    expect((await request(app).post(`/api/v1/admin/orders/${order._id}/unarchive`).set(admin.auth)).status).toBe(200);
  });

  it('with autoIssueProofs off, payment stops at ORDER and the first issued proof drives ARTWORK -> PROOF', async () => {
    await Setting.updateOne({ key: 'autoIssueProofs' }, { $set: { value: false } });
    try {
      const order = await createOrder(customer.auth, customer.user._id);
      const paid = await payOrder(order);
      expect(paid!.status).toBe('ORDER');
      expect(allowedTransitions(paid!, 'admin')).toEqual(['ARTWORK', 'CANCELLED']);
      const blocked = await setStatus(order._id, 'ARTWORK');
      expect(blocked.status).toBe(200);
      const noProof = await setStatus(order._id, 'PROOF');
      expect(noProof.body.error.code).toBe('PROOFS_NOT_ISSUED');
      const item = (await OrderItem.findOne({ order: order._id }).lean())!;
      const v = await request(app).post(`/api/v1/proofs/items/${item._id}/versions`).set(admin.auth).send({});
      expect(v.status).toBe(201);
      expect((await Order.findById(order._id).lean())!.status).toBe('PROOF');
    } finally {
      await Setting.updateOne({ key: 'autoIssueProofs' }, { $set: { value: true } });
    }
  });

  it('admins can cancel paid orders; concurrent transitions cannot both win', async () => {
    const order = await createOrder(customer.auth, customer.user._id);
    await payOrder(order);
    const results = await Promise.allSettled([
      transition(order._id, 'CANCELLED', { id: String(admin.user._id), role: 'admin' }, 'a'),
      transition(order._id, 'CANCELLED', { id: String(admin.user._id), role: 'admin' }, 'b'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const o = (await Order.findById(order._id).lean())!;
    expect(o.status).toBe('CANCELLED');
    expect(o.statusHistory.filter((h) => h.to === 'CANCELLED')).toHaveLength(1);
  });
});
