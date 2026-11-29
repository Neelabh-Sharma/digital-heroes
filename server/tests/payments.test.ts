import { describe, it, expect, beforeAll, vi, afterEach } from 'vitest';
import request from 'supertest';
import type Stripe from 'stripe';
import { app, createUser, seedCatalogue, createOrder, sessionEvent, postWebhook, drainJobs } from './s3fixtures';
import { getStripe, checkoutLineAmounts } from '../src/services/payment.service';
import { Invoice, Notification, Order, OrderItem, Payment, Proof, ProofVersion, WebhookEvent } from '../src/models';
import { storage } from '../src/services/storage.service';

describe('Payments (Stripe Checkout + webhook)', () => {
  let customer: Awaited<ReturnType<typeof createUser>>;
  let admin: Awaited<ReturnType<typeof createUser>>;

  beforeAll(async () => {
    await seedCatalogue();
    customer = await createUser('customer');
    admin = await createUser('admin');
  });
  afterEach(() => vi.restoreAllMocks());

  it('creates a Checkout Session with server amounts that sum to the order total', async () => {
    const order = await createOrder(customer.auth, customer.user._id, { quantity: 77 });
    // Only the Stripe network call is mocked; everything else is real.
    const create = vi
      .spyOn(getStripe().checkout.sessions, 'create')
      .mockResolvedValue({ id: 'cs_test_mocked_1', url: 'https://checkout.stripe.com/c/pay/cs_test_mocked_1' } as never);
    const res = await request(app).post('/api/v1/payments/checkout-session').set(customer.auth).send({ orderId: order._id, amount: 1 });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_mocked_1', sessionId: 'cs_test_mocked_1' });
    const params = create.mock.calls[0][0] as unknown as Stripe.Checkout.SessionCreateParams;
    expect(params.mode).toBe('payment');
    expect(params.currency).toBe('inr');
    expect(params.metadata).toMatchObject({ orderId: order._id });
    expect(params.client_reference_id).toBe(order._id);
    expect(params.customer_email).toBe('buyer@example.com');
    expect(params.success_url).toContain(`/checkout/result?order=${order._id}&session_id={CHECKOUT_SESSION_ID}`);
    expect(params.cancel_url).toContain(`/checkout/result?order=${order._id}&cancelled=1`);
    const sum = params.line_items!.reduce((a, l) => a + (l.price_data!.unit_amount as number) * (l.quantity as number), 0);
    expect(sum).toBe(order.totals.total);
    const payment = await Payment.findOne({ stripeCheckoutSessionId: 'cs_test_mocked_1' }).lean();
    expect(payment).toMatchObject({ amount: order.totals.total, status: 'created' });
    expect((await Order.findById(order._id).lean())!.paymentStatus).toBe('pending');

    // Another customer cannot start checkout for it
    const other = await createUser('customer');
    const foreign = await request(app).post('/api/v1/payments/checkout-session').set(other.auth).send({ orderId: order._id });
    expect(foreign.status).toBe(404);
  });

  it('rounds line amounts so the session total always equals the order total', () => {
    expect(checkoutLineAmounts([{ pricing: { total: 1000 } }, { pricing: { total: 2001 } }], 3000)).toEqual([1000, 2000]);
  });

  it('returns 503 PAYMENTS_NOT_CONFIGURED without a Stripe secret key', async () => {
    const order = await createOrder(customer.auth, customer.user._id);
    const { env } = await import('../src/config/env');
    const saved = env.STRIPE_SECRET_KEY;
    env.STRIPE_SECRET_KEY = undefined;
    try {
      const res = await request(app).post('/api/v1/payments/checkout-session').set(customer.auth).send({ orderId: order._id });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');
    } finally {
      env.STRIPE_SECRET_KEY = saved;
    }
  });

  it('rejects webhooks with a missing or bad signature (400) and never marks the order paid', async () => {
    const order = await createOrder(customer.auth, customer.user._id);
    const event = sessionEvent(order);
    const unsigned = await request(app).post('/api/v1/payments/webhook').set('Content-Type', 'application/json').send(JSON.stringify(event));
    expect(unsigned.status).toBe(400);
    const forged = await postWebhook(event, 'whsec_attacker_secret');
    expect(forged.status).toBe(400);
    expect(forged.body.error.code).toBe('WEBHOOK_SIGNATURE_INVALID');
    expect((await Order.findById(order._id).lean())!.paymentStatus).toBe('unpaid');
    expect(await WebhookEvent.countDocuments({ eventId: event.id })).toBe(0);
  });

  it('a valid paid event marks the order paid -> ORDER -> PROOF with invoice, notifications and proof v1', async () => {
    const order = await createOrder(customer.auth, customer.user._id, { quantity: 150 });
    const event = sessionEvent(order);
    const res = await postWebhook(event);
    expect(res.status).toBe(200);
    expect(res.body.data.outcome).toBe('paid');
    await drainJobs();

    const paid = (await Order.findById(order._id).lean())!;
    expect(paid.paymentStatus).toBe('paid');
    expect(paid.paidAt).toBeTruthy();
    expect(paid.statusHistory.map((h) => h.to)).toEqual(['QUOTE', 'ORDER', 'ARTWORK', 'PROOF']);
    expect(paid.statusHistory[1].byRole).toBe('system');
    expect(paid.status).toBe('PROOF');

    const inv = (await Invoice.findOne({ order: order._id }).lean())!;
    expect(inv.invoiceNumber).toMatch(new RegExp(`^INV-${new Date().getFullYear()}-\\d{6}$`));
    expect(inv.total).toBe(order.totals.total);
    expect(inv.lines).toHaveLength(1);
    expect(inv.lines[0]).toMatchObject({ quantity: 150, accountCode: '200', taxType: 'OUTPUT' });
    expect(inv.pdf?.key).toBeTruthy();
    const pdf = await storage().get(inv.pdf!.bucket!, inv.pdf!.key!);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

    const item = (await OrderItem.findOne({ order: order._id }).lean())!;
    expect(item.proofState).toBe('pending');
    const proof = (await Proof.findById(item.proof).lean())!;
    expect(proof.status).toBe('awaiting_customer');
    const v1 = (await ProofVersion.findById(proof.latestVersion).lean())!;
    expect(v1.version).toBe(1);
    expect(v1.createdByRole).toBe('system');
    expect(v1.files?.previewPng?.key).toBeTruthy();
    const png = await storage().get(v1.files!.previewPng!.bucket!, v1.files!.previewPng!.key!);
    expect(png.subarray(1, 4).toString()).toBe('PNG');

    const customerNotes = await Notification.find({ user: customer.user._id, 'meta.orderId': order._id }).lean();
    expect(customerNotes.map((n) => n.type)).toEqual(expect.arrayContaining(['payment_received', 'proof_ready']));
    expect(await Notification.countDocuments({ user: admin.user._id, type: 'payment_received' })).toBeGreaterThanOrEqual(1);

    const status = await request(app).get(`/api/v1/payments/orders/${order._id}/status`).set(customer.auth);
    expect(status.body.data).toMatchObject({ paymentStatus: 'paid', status: 'PROOF' });

    const detail = await request(app).get(`/api/v1/orders/${order._id}`).set(customer.auth);
    expect(detail.body.data.invoice.invoiceNumber).toBe(inv.invoiceNumber);
    expect(detail.body.data.items[0].previewUrl).toMatch(/^\/api\/v1\/files\/local\?/);

    const dl = await request(app).get(`/api/v1/invoices/${inv._id}/download`).set(customer.auth);
    expect(dl.status).toBe(200);
    const file = await request(app).get(dl.body.data.url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
  });

  it('duplicate deliveries are acknowledged without re-processing', async () => {
    const order = await createOrder(customer.auth, customer.user._id);
    const event = sessionEvent(order);
    expect((await postWebhook(event)).status).toBe(200);
    const dup = await postWebhook(event);
    expect(dup.status).toBe(200);
    expect(dup.body.data.duplicate).toBe(true);
    // Same session replayed under a NEW event id: the already-paid guard holds.
    const replay = await postWebhook({ ...event, id: `${event.id}_replay` });
    expect(replay.status).toBe(200);
    expect(replay.body.data.outcome).toBe('already_paid');
    await drainJobs();
    expect(await Invoice.countDocuments({ order: order._id })).toBe(1);
    const o = (await Order.findById(order._id).lean())!;
    expect(o.statusHistory.filter((h) => h.to === 'ORDER')).toHaveLength(1);
    expect(await ProofVersion.countDocuments({ order: order._id })).toBe(1);
  });

  it('rejects amount or currency mismatches', async () => {
    const order = await createOrder(customer.auth, customer.user._id);
    const low = await postWebhook(sessionEvent(order, { amount: order.totals.total - 100 }));
    expect(low.status).toBe(200);
    expect(low.body.data.rejected).toBe('AMOUNT_MISMATCH');
    const usd = await postWebhook(sessionEvent(order, { currency: 'usd' }));
    expect(usd.body.data.rejected).toBe('AMOUNT_MISMATCH');
    const o = (await Order.findById(order._id).lean())!;
    expect(o.paymentStatus).not.toBe('paid');
    expect(o.status).toBe('QUOTE');
    expect(await Invoice.countDocuments({ order: order._id })).toBe(0);
  });

  it('handles expired and failed sessions without touching paid orders', async () => {
    const order = await createOrder(customer.auth, customer.user._id);
    vi.spyOn(getStripe().checkout.sessions, 'create').mockResolvedValue({ id: 'cs_test_expiring', url: 'https://checkout.stripe.com/x' } as never);
    await request(app).post('/api/v1/payments/checkout-session').set(customer.auth).send({ orderId: order._id });
    const expired = await postWebhook(sessionEvent(order, { type: 'checkout.session.expired', sessionId: 'cs_test_expiring', paymentStatus: 'unpaid' }));
    expect(expired.status).toBe(200);
    expect((await Payment.findOne({ stripeCheckoutSessionId: 'cs_test_expiring' }).lean())!.status).toBe('expired');
    expect((await Order.findById(order._id).lean())!.paymentStatus).toBe('unpaid');

    const paidOrder = await createOrder(customer.auth, customer.user._id);
    const sid = 'cs_test_paid_then_failed';
    await postWebhook(sessionEvent(paidOrder, { sessionId: sid }));
    await postWebhook(sessionEvent(paidOrder, { type: 'checkout.session.async_payment_failed', sessionId: sid, paymentStatus: 'unpaid' }));
    expect((await Order.findById(paidOrder._id).lean())!.paymentStatus).toBe('paid');
    await drainJobs();
  });

  it('refuses checkout for already-paid orders', async () => {
    const order = await createOrder(customer.auth, customer.user._id);
    await postWebhook(sessionEvent(order));
    await drainJobs();
    const res = await request(app).post('/api/v1/payments/checkout-session').set(customer.auth).send({ orderId: order._id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_PAID');
  });
});
