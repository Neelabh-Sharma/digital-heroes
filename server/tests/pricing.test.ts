import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from './helpers';
import { Material, PricingRule, Product, ProductAttribute, ProductCategory } from '../src/models';
import { quote, type QuoteInput } from '../src/services/pricing.service';

/**
 * Fixture product with round numbers so every expectation can be derived by hand:
 *   base = 1000 + area(cm2) * 10, setup 5000; 100 x 100 mm => area 100 => base 2000/unit.
 */
let productId: string;
let categoryId: string;
let matStd: string;
let matPremium: string;
let finNone: string;
let finLam: string;
let foreignMat: string;

const cfg = (o: Partial<QuoteInput> = {}): QuoteInput => ({
  productId,
  widthMm: 100,
  heightMm: 100,
  quantity: 10,
  materialId: matStd,
  finishId: finNone,
  options: { colour: 'black' },
  ...o,
});

async function expect422(input: QuoteInput, path: string) {
  await expect(quote(input)).rejects.toMatchObject({ statusCode: 422, details: expect.arrayContaining([expect.objectContaining({ path })]) });
}

beforeAll(async () => {
  const cat = await ProductCategory.create({ slug: 'test-division', name: 'Test Division' });
  categoryId = String(cat._id);
  const [a, b, c, d, e] = await Material.create([
    { slug: 't-std', name: 'Standard stock', kind: 'substrate' },
    { slug: 't-premium', name: 'Premium stock', kind: 'substrate', priceMultiplier: 1.5, pricePerSqCm: 2, pricePerUnit: 100 },
    { slug: 't-none', name: 'No finish', kind: 'finish' },
    { slug: 't-lam', name: 'Laminate', kind: 'finish', pricePerSqCm: 1 },
    { slug: 't-foreign', name: 'Foreign stock', kind: 'substrate' },
  ]);
  [matStd, matPremium, finNone, finLam, foreignMat] = [a, b, c, d, e].map((m) => String(m._id));
  const p = await Product.create({
    slug: 'test-product',
    name: 'Test Product',
    category: cat._id,
    pricing: { baseUnitPrice: 1000, ratePerSqCm: 10, setupFee: 5000, minUnitPrice: 0 },
    dimensions: { minWidthMm: 10, maxWidthMm: 500, minHeightMm: 10, maxHeightMm: 500, stepMm: 1, defaultWidthMm: 100, defaultHeightMm: 100 },
    quantity: { min: 1, max: 10000, step: 1, default: 10 },
    materials: [a._id, b._id],
    finishes: [c._id, d._id],
  });
  productId = String(p._id);
  await ProductAttribute.create([
    {
      product: p._id, key: 'grade', label: 'Grade', type: 'select', defaultValue: 'std', sortOrder: 1,
      options: [
        { value: 'std', label: 'Standard' },
        { value: 'premium', label: 'Premium', pricePerUnit: 200, pricePerOrder: 3000, priceMultiplier: 1.1 },
      ],
    },
    { product: p._id, key: 'holes', label: 'Holes', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 50, pricePerOrder: 1000 }, sortOrder: 2 },
    { product: p._id, key: 'lines', label: 'Lines', type: 'number', defaultValue: 0, numberConfig: { min: 0, max: 5, pricePerUnitPerStep: 40 }, sortOrder: 3 },
    { product: p._id, key: 'colour', label: 'Colour', type: 'select', required: true, sortOrder: 4, options: [{ value: 'black', label: 'Black' }, { value: 'red', label: 'Red' }] },
  ]);
  await PricingRule.create([
    {
      name: 'Global volume', type: 'volume_discount', scope: 'global',
      tiers: [
        { minQty: 1, maxQty: 49, percent: 0 },
        { minQty: 50, maxQty: 99, percent: 5 },
        { minQty: 100, maxQty: 249, percent: 10 },
        { minQty: 250, maxQty: 499, percent: 15 },
        { minQty: 500, percent: 20 },
      ],
    },
    { name: 'GST', type: 'tax', scope: 'global', taxRate: 0.18, taxLabel: 'GST' },
  ]);
});

describe('pricing engine - arithmetic', () => {
  it('prices the base configuration', async () => {
    const q = await quote(cfg());
    expect(q.areaSqCm).toBe(100);
    expect(q.unit).toEqual({ base: 2000, material: 0, finish: 0, options: 0, subtotal: 2000 });
    expect(q.setupFee).toBe(5000);
    expect(q.subtotal).toBe(2000 * 10 + 5000);
    expect(q.discount.percent).toBe(0);
    expect(q.net).toBe(25000);
    expect(q.tax).toEqual({ rate: 0.18, label: 'GST', amount: 4500 });
    expect(q.total).toBe(29500);
    expect(q.unitPrice).toBe(2500);
    expect(q.unitPriceInclTax).toBe(2950);
    expect(q.material).toEqual({ id: matStd, name: 'Standard stock' });
    expect(q.currency).toBe('inr');
    expect(q.lines.some((l) => l.label.startsWith('Set-up') && l.amount === 5000)).toBe(true);
  });

  it('scales the base price with area', async () => {
    expect((await quote(cfg({ widthMm: 200 }))).unit.base).toBe(3000);
    expect((await quote(cfg({ widthMm: 50, heightMm: 50 }))).unit.base).toBe(1250);
  });

  it('applies the minimum unit price floor', async () => {
    await Product.updateOne({ _id: productId }, { 'pricing.minUnitPrice': 1500 });
    expect((await quote(cfg({ widthMm: 10, heightMm: 10 }))).unit.base).toBe(1500);
    await Product.updateOne({ _id: productId }, { 'pricing.minUnitPrice': 0 });
  });

  it('adds material and finish surcharges', async () => {
    const q = await quote(cfg({ materialId: matPremium, finishId: finLam }));
    // premium: 2000 * (1.5 - 1) + 100 cm2 * 2 + 100 = 1300 ; laminate: 100 cm2 * 1 = 100
    expect(q.unit.material).toBe(1300);
    expect(q.unit.finish).toBe(100);
    expect(q.unit.subtotal).toBe(3400);
    expect(q.finish?.name).toBe('Laminate');
  });

  it('defaults to the first material / finish when none is given', async () => {
    const q = await quote(cfg({ materialId: undefined, finishId: undefined }));
    expect(q.material?.id).toBe(matStd);
    expect(q.finish?.id).toBe(finNone);
  });

  it('prices product options per unit, per order and as base multipliers', async () => {
    const q = await quote(cfg({ options: { colour: 'red', grade: 'premium', holes: true, lines: 3 } }));
    expect(q.unit.base).toBe(2200); // 2000 * 1.1
    expect(q.unit.options).toBe(200 + 50 + 3 * 40);
    expect(q.optionsPerOrder).toBe(3000 + 1000);
    expect(q.subtotal).toBe((2200 + 370) * 10 + 5000 + 4000);
    expect(q.options.find((o) => o.key === 'grade')).toMatchObject({ valueLabel: 'Premium', perUnit: 200, perOrder: 3000 });
    expect(q.options.find((o) => o.key === 'lines')).toMatchObject({ valueLabel: '3', perUnit: 120 });
  });

  it.each([
    [49, 0],
    [50, 5],
    [99, 5],
    [100, 10],
    [249, 10],
    [250, 15],
    [499, 15],
    [500, 20],
  ])('qty %i gets the %i%% tier, discounting only the per-unit portion', async (qty, pct) => {
    const q = await quote(cfg({ quantity: qty }));
    expect(q.discount.percent).toBe(pct);
    expect(q.discount.amount).toBe(Math.round((2000 * qty * pct) / 100)); // set-up fee never discounted
    expect(q.net).toBe(q.subtotal - q.discount.amount);
    expect(q.tax.amount).toBe(Math.round(q.net * 0.18));
    expect(q.total).toBe(q.net + q.tax.amount);
    expect(q.subtotal).toBe(q.unit.subtotal * qty + q.setupFee + q.optionsPerOrder);
  });

  it('reports the current tier and how far away the next one is', async () => {
    const q = await quote(cfg({ quantity: 49 }));
    expect(q.discount.tier).toEqual({ minQty: 1, maxQty: 49, percent: 0 });
    expect(q.discount.nextTier).toEqual({ minQty: 50, maxQty: 99, percent: 5, unitsAway: 1 });
    const top = await quote(cfg({ quantity: 600 }));
    expect(top.discount.nextTier).toBeUndefined();
  });

  it('keeps totals internally consistent with odd numbers', async () => {
    const q = await quote(cfg({ widthMm: 73, heightMm: 41, quantity: 137, materialId: matPremium, finishId: finLam, options: { colour: 'black', lines: 1 } }));
    const sumLines = q.lines.reduce((s, l) => s + l.amount, 0);
    expect(sumLines).toBe(q.total);
    expect(Number.isInteger(q.total) && Number.isInteger(q.tax.amount) && Number.isInteger(q.discount.amount)).toBe(true);
  });
});

describe('pricing engine - rule resolution', () => {
  it('product rule beats category rule beats global rule', async () => {
    const catRule = await PricingRule.create({ name: 'Cat', type: 'volume_discount', scope: 'category', category: categoryId, tiers: [{ minQty: 1, percent: 25 }] });
    expect((await quote(cfg())).discount.percent).toBe(25);

    const low = await PricingRule.create({ name: 'Prod low', type: 'volume_discount', scope: 'product', product: productId, priority: 1, tiers: [{ minQty: 1, percent: 30 }] });
    const high = await PricingRule.create({ name: 'Prod high', type: 'volume_discount', scope: 'product', product: productId, priority: 5, tiers: [{ minQty: 1, percent: 35 }] });
    expect((await quote(cfg())).discount.percent).toBe(35);

    await PricingRule.updateOne({ _id: high._id }, { isActive: false });
    expect((await quote(cfg())).discount.percent).toBe(30);

    await PricingRule.deleteMany({ _id: { $in: [catRule._id, low._id, high._id] } });
    expect((await quote(cfg())).discount.percent).toBe(0);
  });

  it('uses the active tax rule and falls back to GST 18% without one', async () => {
    const reduced = await PricingRule.create({ name: 'Reduced', type: 'tax', scope: 'product', product: productId, taxRate: 0.05, taxLabel: 'GST (5%)' });
    const q = await quote(cfg());
    expect(q.tax).toEqual({ rate: 0.05, label: 'GST (5%)', amount: 1250 });
    await reduced.deleteOne();

    await PricingRule.updateMany({ type: 'tax' }, { isActive: false });
    expect((await quote(cfg())).tax.rate).toBe(0.18);
    await PricingRule.updateMany({ type: 'tax' }, { isActive: true });
  });
});

describe('pricing engine - validation', () => {
  it('rejects out-of-range or off-step sizes', async () => {
    await expect422(cfg({ widthMm: 5 }), 'widthMm');
    await expect422(cfg({ heightMm: 501 }), 'heightMm');
    await expect422(cfg({ widthMm: 100.5 }), 'widthMm');
  });

  it('rejects quantities outside the product range or step', async () => {
    await expect422(cfg({ quantity: 20000 }), 'quantity');
    await expect422(cfg({ quantity: 2.5 }), 'quantity');
    await Product.updateOne({ _id: productId }, { 'quantity.min': 50, 'quantity.step': 50 });
    await expect422(cfg({ quantity: 75 }), 'quantity');
    expect((await quote(cfg({ quantity: 150 }))).quantity).toBe(150);
    await Product.updateOne({ _id: productId }, { 'quantity.min': 1, 'quantity.step': 1 });
  });

  it('rejects materials and finishes that do not belong to the product', async () => {
    await expect422(cfg({ materialId: foreignMat }), 'materialId');
    await expect422(cfg({ finishId: matStd }), 'finishId');
  });

  it('rejects inactive materials', async () => {
    await Material.updateOne({ _id: matPremium }, { isActive: false });
    await expect422(cfg({ materialId: matPremium }), 'materialId');
    await Material.updateOne({ _id: matPremium }, { isActive: true });
  });

  it('rejects missing required options, invalid values and unknown keys', async () => {
    await expect422(cfg({ options: {} }), 'options.colour');
    await expect422(cfg({ options: { colour: 'purple' } }), 'options.colour');
    await expect422(cfg({ options: { colour: 'black', lines: 9 } }), 'options.lines');
    await expect422(cfg({ options: { colour: 'black', holes: 'maybe' } }), 'options.holes');
    await expect422(cfg({ options: { colour: 'black', sparkle: true } }), 'options.sparkle');
  });

  it('404s for unknown or inactive products', async () => {
    await expect(quote(cfg({ productId: '64b000000000000000000000' }))).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('POST /api/v1/pricing/quote', () => {
  it('returns a server-computed quote and ignores client-supplied totals', async () => {
    const res = await request(app)
      .post('/api/v1/pricing/quote')
      .send({ ...cfg(), total: 1, net: 1, unitPrice: 1, discount: { percent: 90, amount: 99999 }, unit: { base: 1 } });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.total).toBe(29500);
    expect(res.body.data.unit.base).toBe(2000);
    expect(res.body.data.discount.percent).toBe(0);
  });

  it('returns 422 with field details for invalid configurations', async () => {
    const res = await request(app).post('/api/v1/pricing/quote').send(cfg({ widthMm: 9999 }));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].path).toBe('widthMm');
    const bad = await request(app).post('/api/v1/pricing/quote').send({ productId: 'nope', widthMm: 10, heightMm: 10, quantity: 1 });
    expect(bad.status).toBe(422);
  });

  it('GET /pricing/rules exposes the active tiers and tax', async () => {
    const res = await request(app).get('/api/v1/pricing/rules');
    expect(res.status).toBe(200);
    expect(res.body.data.discountTiers).toHaveLength(5);
    expect(res.body.data.tax).toEqual({ rate: 0.18, label: 'GST' });
  });
});
