import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, createUser, seedCatalogue, orderBody, createOrder, product } from './s3fixtures';
import { quote } from '../src/services/pricing.service';
import { OrderItem } from '../src/models';

describe('Orders', () => {
  let customer: Awaited<ReturnType<typeof createUser>>;
  let admin: Awaited<ReturnType<typeof createUser>>;

  beforeAll(async () => {
    await seedCatalogue();
    customer = await createUser('customer');
    admin = await createUser('admin');
  });

  it('creates a QUOTE order priced on the server with a DH-YYYY-NNNNNN number and design snapshot', async () => {
    const body = await orderBody(customer.user._id, { quantity: 120 });
    const res = await request(app).post('/api/v1/orders').set(customer.auth).send(body);
    expect(res.status).toBe(201);
    const o = res.body.data;
    expect(o.orderNumber).toMatch(new RegExp(`^DH-${new Date().getFullYear()}-\\d{6}$`));
    expect(o.status).toBe('QUOTE');
    expect(o.paymentStatus).toBe('unpaid');
    expect(o.statusHistory[0].to).toBe('QUOTE');
    expect(o.categorySlugs).toEqual(['labels-stickers']);

    const q = await quote({ productId: body.items[0].productId, widthMm: 50, heightMm: 50, quantity: 120, materialId: body.items[0].materialId, finishId: body.items[0].finishId });
    expect(o.totals.total).toBe(q.total);
    expect(o.totals.net + o.totals.tax).toBe(o.totals.total);
    expect(o.totals.discount).toBe(q.discount.amount);
    expect(q.discount.percent).toBe(10); // 100-249 tier
    expect(o.items).toHaveLength(1);
    expect(o.items[0].pricing.total).toBe(q.total);
    expect(o.items[0].lineTotal).toBe(q.net);
    expect(o.items[0].artworkSource).toBe('designer');
    expect(o.items[0].designSnapshot.elements[0].text).toBe('HELLO HEROES');
    expect(o.items[0].productSnapshot.slug).toBe('custom-vinyl-stickers');
    expect(o.items[0].configuration.materialName).toBeTruthy();
  });

  it('ignores tampered client prices and totals', async () => {
    const body = await orderBody(customer.user._id, { quantity: 100 });
    const tampered = {
      ...body,
      totals: { total: 1, subtotal: 1, net: 1, tax: 0 },
      total: 1,
      items: body.items.map((i) => ({ ...i, price: 1, total: 1, pricing: { total: 1 }, unitPrice: 1 })),
    };
    const res = await request(app).post('/api/v1/orders').set(customer.auth).send(tampered);
    expect(res.status).toBe(201);
    const q = await quote({ productId: body.items[0].productId, widthMm: 50, heightMm: 50, quantity: 100, materialId: body.items[0].materialId, finishId: body.items[0].finishId });
    expect(res.body.data.totals.total).toBe(q.total);
    expect(res.body.data.totals.total).toBeGreaterThan(1000);
    const item = await OrderItem.findOne({ order: res.body.data._id }).lean();
    expect(item!.pricing.total).toBe(q.total);
  });

  it('aggregates totals across several items', async () => {
    const a = await orderBody(customer.user._id, { quantity: 50, text: 'ONE' });
    const b = await orderBody(customer.user._id, { quantity: 300, text: 'TWO' });
    const res = await request(app).post('/api/v1/orders').set(customer.auth).send({ ...a, items: [...a.items, ...b.items] });
    expect(res.status).toBe(201);
    const items = res.body.data.items;
    expect(items.map((i: { lineNumber: number }) => i.lineNumber)).toEqual([1, 2]);
    expect(res.body.data.totals.total).toBe(items[0].pricing.total + items[1].pricing.total);
    expect(res.body.data.itemCount).toBe(2);
  });

  it('validates items: artwork source, quantities, configuration', async () => {
    const body = await orderBody(customer.user._id);
    const base = body.items[0];
    const none = await request(app).post('/api/v1/orders').set(customer.auth).send({ ...body, items: [{ ...base, designId: undefined }] });
    expect(none.status).toBe(422);
    const both = await request(app).post('/api/v1/orders').set(customer.auth).send({ ...body, items: [{ ...base, artworkFileIds: [base.designId] }] });
    expect(both.status).toBe(422);
    const empty = await request(app).post('/api/v1/orders').set(customer.auth).send({ ...body, items: [] });
    expect(empty.status).toBe(422);
    // Below the product minimum (25) -> rejected by the pricing engine
    const tooFew = await request(app).post('/api/v1/orders').set(customer.auth).send({ ...body, items: [{ ...base, quantity: 2 }] });
    expect(tooFew.status).toBe(422);
    expect(tooFew.body.error.message).toMatch(/^Item 1:/);
    // Design size must match the configured size
    const wrongSize = await request(app).post('/api/v1/orders').set(customer.auth).send({ ...body, items: [{ ...base, widthMm: 80 }] });
    expect(wrongSize.status).toBe(422);
    // Another customer's design cannot be used
    const other = await createUser('customer');
    const foreign = await request(app).post('/api/v1/orders').set(other.auth).send(body);
    expect(foreign.status).toBe(404);
    expect((await request(app).post('/api/v1/orders').send(body)).status).toBe(401);
  });

  it('lists own orders for customers and filters for admins', async () => {
    const mine = await request(app).get('/api/v1/orders').set(customer.auth);
    expect(mine.status).toBe(200);
    expect(mine.body.meta.total).toBeGreaterThanOrEqual(3);
    expect(mine.body.data.every((o: { customer: string }) => o.customer === String(customer.user._id))).toBe(true);

    const other = await createUser('customer');
    await createOrder(other.auth, other.user._id);
    const adminAll = await request(app).get('/api/v1/orders').set(admin.auth);
    expect(adminAll.body.meta.total).toBe(mine.body.meta.total + 1);
    const byCustomer = await request(app).get(`/api/v1/orders?customer=${other.user._id}`).set(admin.auth);
    expect(byCustomer.body.meta.total).toBe(1);
    expect(byCustomer.body.data[0].allowedTransitions).toEqual(['CANCELLED']);
    const num = byCustomer.body.data[0].orderNumber;
    const byQ = await request(app).get(`/api/v1/orders?q=${num}`).set(admin.auth);
    expect(byQ.body.data.map((o: { orderNumber: string }) => o.orderNumber)).toEqual([num]);
    const byStatus = await request(app).get('/api/v1/orders?status=QUOTE,ORDER&category=labels-stickers').set(admin.auth);
    expect(byStatus.body.meta.total).toBe(adminAll.body.meta.total);
    const none = await request(app).get('/api/v1/orders?category=trophies').set(admin.auth);
    expect(none.body.meta.total).toBe(0);
    const future = await request(app).get(`/api/v1/orders?from=${new Date(Date.now() + 86400_000).toISOString()}`).set(admin.auth);
    expect(future.body.meta.total).toBe(0);
    const bad = await request(app).get('/api/v1/orders?status=NOPE').set(admin.auth);
    expect(bad.status).toBe(422);
  });

  it('shows order detail with items, invoice placeholder and admin-only allowed transitions', async () => {
    const o = await createOrder(customer.auth, customer.user._id);
    const c = await request(app).get(`/api/v1/orders/${o._id}`).set(customer.auth);
    expect(c.status).toBe(200);
    expect(c.body.data.items).toHaveLength(1);
    expect(c.body.data.invoice).toBeNull();
    expect(c.body.data.allowedTransitions).toBeUndefined();
    const a = await request(app).get(`/api/v1/orders/${o._id}`).set(admin.auth);
    expect(a.body.data.allowedTransitions).toEqual(['CANCELLED']);
  });

  it('lets the customer cancel a QUOTE order (once)', async () => {
    const o = await createOrder(customer.auth, customer.user._id);
    const res = await request(app).post(`/api/v1/orders/${o._id}/cancel`).set(customer.auth).send({ reason: 'Changed my mind' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('CANCELLED');
    expect(res.body.data.cancelledAt).toBeTruthy();
    const again = await request(app).post(`/api/v1/orders/${o._id}/cancel`).set(customer.auth).send({});
    expect(again.status).toBe(409);
  });

  it('accepts uploaded artwork as the artwork source', async () => {
    const { ArtworkFile } = await import('../src/models');
    const { storage, BUCKETS } = await import('../src/services/storage.service');
    const sharp = (await import('sharp')).default;
    const png = await sharp({ create: { width: 800, height: 800, channels: 3, background: '#c8642d' } }).png().toBuffer();
    const stored = await storage().put(BUCKETS.artwork, `test/${Date.now()}.png`, png, 'image/png');
    const { sha256 } = await import('../src/utils/crypto');
    const file = await ArtworkFile.create({
      owner: customer.user._id,
      originalName: 'logo.png',
      mimeType: 'image/png',
      kind: 'png',
      purpose: 'print-ready',
      sizeBytes: png.length,
      checksum: sha256(png),
      storage: { bucket: stored.bucket, key: stored.key },
      meta: { widthPx: 800, heightPx: 800 },
    });
    const p = await product();
    const res = await request(app)
      .post('/api/v1/orders')
      .set(customer.auth)
      .send({ items: [{ productId: String(p._id), widthMm: 50, heightMm: 50, quantity: 60, materialId: String(p.materials[0]), artworkFileIds: [String(file._id)] }] });
    expect(res.status).toBe(201);
    expect(res.body.data.items[0].artworkSource).toBe('upload');
    expect(res.body.data.items[0].artworkFiles).toEqual([String(file._id)]);
    expect(res.body.data.customerDetails.email).toBe(customer.user.email); // defaults from the profile
  });
});
