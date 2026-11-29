import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, createUser, seedCatalogue, createOrder, payOrder, orderBody } from './s3fixtures';
import { Order } from '../src/models';

type U = Awaited<ReturnType<typeof createUser>>;

describe('Reports', () => {
  let customer: U;
  let admin: U;
  beforeAll(async () => {
    await seedCatalogue();
    customer = await createUser('customer', { company: 'Report Co, Ltd' });
    admin = await createUser('admin');
  });

  it('summary aggregates paid orders by status, category, day and product', async () => {
    const before = (await request(app).get('/api/v1/reports/summary').set(admin.auth)).body.data;
    const stickers = await createOrder(customer.auth, customer.user._id, { quantity: 200 });
    const trophy = await orderBody(customer.user._id, { slug: 'acrylic-trophies', quantity: 3 });
    trophy.customerDetails = { ...trophy.customerDetails, company: 'Report Co, Ltd' } as typeof trophy.customerDetails;
    const trophyOrder = (await request(app).post('/api/v1/orders').set(customer.auth).send(trophy)).body.data;
    await createOrder(customer.auth, customer.user._id); // unpaid quote: not revenue
    await payOrder(stickers);
    await payOrder(trophyOrder);

    const res = await request(app).get('/api/v1/reports/summary').set(admin.auth);
    expect(res.status).toBe(200);
    const s = res.body.data;
    const revenue = stickers.totals.total + trophyOrder.totals.total;
    expect(s.totals.revenue - before.totals.revenue).toBe(revenue);
    expect(s.totals.paidOrders - before.totals.paidOrders).toBe(2);
    expect(s.totals.orders - before.totals.orders).toBe(3);
    expect(s.totals.averageOrderValue).toBe(Math.round(s.totals.revenue / s.totals.paidOrders));
    expect(s.byStatus.find((x: { status: string }) => x.status === 'QUOTE').count).toBeGreaterThanOrEqual(1);
    const cats = Object.fromEntries(s.byCategory.map((c: { categorySlug: string }) => [c.categorySlug, c]));
    expect(cats.trophies).toMatchObject({ categoryName: 'Trophies', quantity: 3, revenue: trophyOrder.totals.total, orders: 1 });
    expect(s.revenueByDay).toHaveLength(30);
    const today = new Date().toISOString().slice(0, 10);
    expect(s.revenueByDay.at(-1).date).toBe(today);
    expect(s.revenueByDay.at(-1).revenue).toBe(s.totals.revenue);
    expect(s.topProducts[0]).toHaveProperty('name');
    const empty = await request(app).get('/api/v1/reports/summary?from=2020-01-01&to=2020-01-31').set(admin.auth);
    expect(empty.body.data.totals.revenue).toBe(0);
    expect(empty.body.data.revenueByDay).toHaveLength(31);
  });

  it('exports invoices in Xero import format', async () => {
    const res = await request(app).get('/api/v1/reports/xero-export.csv').set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="xero-invoices-/);
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toBe('ContactName,EmailAddress,InvoiceNumber,InvoiceDate,DueDate,Description,Quantity,UnitAmount,AccountCode,TaxType,Currency');
    expect(lines.length).toBeGreaterThanOrEqual(3);
    const row = lines.find((l) => l.includes('Acrylic Trophies'))!;
    expect(row.startsWith('"Report Co, Ltd"')).toBe(true);
    expect(row).toMatch(/,INV-\d{4}-\d{6},\d{2}\/\d{2}\/\d{4},\d{2}\/\d{2}\/\d{4},/);
    expect(row).toMatch(/,3,\d+\.\d{2,4},200,OUTPUT,INR$/);
    const order = await Order.findOne({ customer: customer.user._id, categorySlugs: 'trophies' }).lean();
    const unit = Number(row.split(',').at(-4));
    expect(Math.round(unit * 3 * 100)).toBeCloseTo(order!.totals!.net, -1);
  });
});

describe('Demo order seed', () => {
  it('builds a realistic history for the demo customer across pipeline stages (idempotent)', async () => {
    const { seed } = await import('../src/scripts/seedData');
    await seed({ withDemoOrders: true });
    const { User, Invoice, ProofApproval } = await import('../src/models');
    const demo = await User.findOne({ email: 'customer@digitalheroes.demo' }).lean();
    expect(demo).toBeTruthy();
    const orders = await Order.find({ customer: demo!._id }).lean();
    const statuses = orders.map((o) => o.status);
    expect(orders.length).toBeGreaterThanOrEqual(6);
    expect(statuses).toEqual(expect.arrayContaining(['QUOTE', 'ORDER', 'PROOF', 'COMPLETED']));
    expect(orders.some((o) => o.archivedAt)).toBe(true);
    expect(await Invoice.countDocuments({ customer: demo!._id })).toBe(orders.filter((o) => o.paymentStatus === 'paid').length);
    expect(await ProofApproval.countDocuments({ order: { $in: orders.map((o) => o._id) } })).toBeGreaterThanOrEqual(3);
    const { seedDemoOrders } = await import('../src/scripts/seedDemoOrders');
    await seedDemoOrders();
    expect(await Order.countDocuments({ customer: demo!._id })).toBe(orders.length);
  });
});
