import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, createUser } from './helpers';
import { seed, PRODUCTS, CATEGORIES } from '../src/scripts/seedData';
import { Product, ProductTemplate, Setting, User } from '../src/models';
import { verifyPassword } from '../src/services/auth.service';

const API = '/api/v1';
let admin: Record<string, string>;
let customer: Record<string, string>;

const EXPECTED_SLUGS = [
  'custom-vinyl-stickers', 'roll-product-labels', 'running-race-bibs', 'event-lanyard-passes',
  'mtb-handlebar-number-boards', 'mtb-pit-boards', 'self-inking-stamps', 'wooden-rubber-stamps',
  'acrylic-trophies', 'engraved-award-plaques', 'laser-cut-signs', 'laser-cut-acrylic-shapes',
];

async function detail(slug: string) {
  const res = await request(app).get(`${API}/products/${slug}`);
  expect(res.status).toBe(200);
  return res.body.data;
}

beforeAll(async () => {
  await seed({ withDemoOrders: false });
  admin = (await createUser('admin')).auth;
  customer = (await createUser('customer')).auth;
});

describe('seeded catalogue', () => {
  it('has the six divisions with product counts', async () => {
    const res = await request(app).get(`${API}/products/categories`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((c: { slug: string }) => c.slug)).toEqual(CATEGORIES.map((c) => c.slug));
    for (const c of res.body.data) {
      expect(c.productCount).toBe(2);
      expect(c.image).toBe(`/images/divisions/${c.slug}.svg`);
    }
  });

  it('lists all 12 products with populated relations and a tax-inclusive fromPrice', async () => {
    const res = await request(app).get(`${API}/products?limit=50`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(12);
    expect(res.body.data.map((p: { slug: string }) => p.slug).sort()).toEqual([...EXPECTED_SLUGS].sort());
    for (const p of res.body.data) {
      expect(p.category.slug).toBeTypeOf('string');
      expect(p.images[0]).toBe(`/images/products/${p.slug}.svg`);
      expect(p.fromPrice).toBeGreaterThan(0);
      if (p.materials.length) expect(p.materials[0].name).toBeTypeOf('string');
    }
  });

  it('fromPrice equals the cheapest default-size quote at minimum quantity', async () => {
    const d = await detail('custom-vinyl-stickers');
    const p = d.product;
    let cheapest = Infinity;
    for (const m of p.materials)
      for (const f of p.finishes) {
        const q = await request(app)
          .post(`${API}/pricing/quote`)
          .send({ productId: p._id, widthMm: p.dimensions.defaultWidthMm, heightMm: p.dimensions.defaultHeightMm, quantity: p.quantity.min, materialId: m._id, finishId: f._id });
        cheapest = Math.min(cheapest, q.body.data.total);
      }
    expect(p.fromPrice).toBe(cheapest);
  });

  it('filters by division slug and text search, and paginates', async () => {
    const stamps = await request(app).get(`${API}/products?category=stamps`);
    expect(stamps.body.data.map((p: { slug: string }) => p.slug).sort()).toEqual(['self-inking-stamps', 'wooden-rubber-stamps']);
    const q = await request(app).get(`${API}/products?q=marathon`);
    expect(q.body.data.map((p: { slug: string }) => p.slug)).toContain('running-race-bibs');
    const none = await request(app).get(`${API}/products?category=does-not-exist`);
    expect(none.body.data).toEqual([]);
    const page = await request(app).get(`${API}/products?limit=5&page=3`);
    expect(page.body.data).toHaveLength(2);
    expect(page.body.meta).toMatchObject({ page: 3, limit: 5, total: 12, pages: 3 });
  });

  it('returns ProductDetail with sorted attributes, templates, tiers and tax', async () => {
    const d = await detail('acrylic-trophies');
    expect(d.product.slug).toBe('acrylic-trophies');
    expect(d.attributes.map((a: { key: string }) => a.key)).toEqual(['base', 'engravingLines', 'giftBox']);
    expect(d.templates.length).toBeGreaterThan(0);
    expect(d.templates[0].elements).toBeUndefined(); // summary only
    expect(d.discountTiers).toHaveLength(5);
    expect(d.tax).toEqual({ rate: 0.18, label: 'GST' });
    const labels = await detail('roll-product-labels');
    expect(labels.discountTiers[0]).toEqual({ minQty: 250, maxQty: 999, percent: 0 }); // product-specific rule
    expect((await request(app).get(`${API}/products/no-such-product`)).status).toBe(404);
  });

  it('seeds valid templates with the contract placeholders for variable-data products', async () => {
    const expected: Record<string, string[]> = {
      'running-race-bibs': ['bib', 'name'],
      'event-lanyard-passes': ['name', 'role'],
      'mtb-handlebar-number-boards': ['number', 'rider'],
    };
    for (const slug of EXPECTED_SLUGS) {
      const p = await Product.findOne({ slug }).lean();
      const res = await request(app).get(`${API}/templates?product=${slug}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      if (expected[slug]) {
        expect(p!.supportsVariableData).toBe(true);
        expect(res.body.data[0].placeholders.sort()).toEqual(expected[slug]);
      }
      const one = await request(app).get(`${API}/templates/${res.body.data[0]._id}`);
      expect(one.body.data.elements.length).toBeGreaterThan(0);
    }
  });

  it('every seeded product prices at its default configuration', async () => {
    for (const seedP of PRODUCTS) {
      const p = await Product.findOne({ slug: seedP.slug }).lean();
      const res = await request(app)
        .post(`${API}/pricing/quote`)
        .send({ productId: String(p!._id), widthMm: p!.dimensions!.defaultWidthMm, heightMm: p!.dimensions!.defaultHeightMm, quantity: p!.quantity!.default });
      expect(res.status, seedP.slug).toBe(200);
      expect(res.body.data.total).toBeGreaterThan(0);
    }
  });

  it('serves the gallery from settings, filterable by division', async () => {
    const all = await request(app).get(`${API}/gallery`);
    expect(all.body.data).toHaveLength(12);
    expect(all.body.data[0].image).toBe(`/images/gallery/${all.body.data[0].id}.svg`);
    const mtb = await request(app).get(`${API}/gallery?category=mtb-boards`);
    expect(mtb.body.data.map((g: { id: string }) => g.id)).toEqual(['gallery-mtb-boards-1', 'gallery-mtb-boards-2']);
  });

  it('creates demo users and settings; re-seeding is idempotent', async () => {
    const u = await User.findOne({ email: 'admin@digitalheroes.demo' }).select('+passwordHash');
    expect(u!.role).toBe('admin');
    expect(await verifyPassword('Admin@12345', u!.passwordHash)).toBe(true);
    expect(await User.exists({ email: 'customer@digitalheroes.demo', role: 'customer' })).toBeTruthy();
    expect((await Setting.findOne({ key: 'autoIssueProofs' }))!.value).toBe(true);
    expect(await Setting.exists({ key: 'businessName' })).toBeTruthy();

    const again = await seed({ withDemoOrders: false });
    expect(again.users).toBe(0);
    expect(await Product.countDocuments()).toBe(12);
    expect(await ProductTemplate.countDocuments()).toBe(14);
    expect((await seed({ onlyIfEmpty: true })).skipped).toBe(true);
  });
});

describe('admin-only catalogue endpoints', () => {
  const guarded: [string, string][] = [
    ['get', '/products/admin/all'],
    ['post', '/products'],
    ['patch', '/products/64b000000000000000000000'],
    ['delete', '/products/64b000000000000000000000'],
    ['get', '/products/materials'],
    ['post', '/products/materials'],
    ['post', '/products/categories'],
    ['get', '/products/64b000000000000000000000/attributes'],
    ['patch', '/products/attributes/64b000000000000000000000'],
    ['post', '/pricing/rules'],
    ['patch', '/pricing/rules/64b000000000000000000000'],
    ['delete', '/pricing/rules/64b000000000000000000000'],
    ['post', '/templates'],
    ['delete', '/templates/64b000000000000000000000'],
  ];

  it.each(guarded)('%s %s -> 401 visitor, 403 customer', async (method, path) => {
    const visitor = await (request(app) as any)[method](`${API}${path}`).send({});
    expect(visitor.status).toBe(401);
    const cust = await (request(app) as any)[method](`${API}${path}`).set(customer).send({});
    expect(cust.status).toBe(403);
  });
});

describe('admin catalogue management', () => {
  it('creates a division, material, product, option and template', async () => {
    const cat = await request(app).post(`${API}/products/categories`).set(admin).send({ slug: 'banners', name: 'Banners', accent: '#123456' });
    expect(cat.status).toBe(201);
    const mat = await request(app).post(`${API}/products/materials`).set(admin).send({ slug: 'pvc-banner-440', name: '440gsm PVC banner', kind: 'substrate' });
    expect(mat.status).toBe(201);
    const dup = await request(app).post(`${API}/products/materials`).set(admin).send({ slug: 'pvc-banner-440', name: 'Dup', kind: 'substrate' });
    expect(dup.status).toBe(409);

    const body = {
      slug: 'pvc-banners',
      name: 'PVC Banners',
      category: cat.body.data._id,
      pricing: { baseUnitPrice: 20000, ratePerSqCm: 1 },
      dimensions: { minWidthMm: 500, maxWidthMm: 5000, minHeightMm: 300, maxHeightMm: 3000, defaultWidthMm: 1000, defaultHeightMm: 600 },
      materials: [mat.body.data._id],
    };
    const bad = await request(app).post(`${API}/products`).set(admin).send({ ...body, dimensions: { ...body.dimensions, defaultWidthMm: 9000 } });
    expect(bad.status).toBe(422);
    const wrongKind = await request(app).post(`${API}/products`).set(admin).send({ ...body, finishes: [mat.body.data._id] });
    expect(wrongKind.status).toBe(422);

    const prod = await request(app).post(`${API}/products`).set(admin).send(body);
    expect(prod.status).toBe(201);
    const id = prod.body.data._id;
    expect(prod.body.data.category.slug).toBe('banners');

    // nested PATCH merges instead of replacing
    const patched = await request(app).patch(`${API}/products/${id}`).set(admin).send({ pricing: { setupFee: 9900 } });
    expect(patched.status).toBe(200);
    expect(patched.body.data.pricing).toMatchObject({ baseUnitPrice: 20000, ratePerSqCm: 1, setupFee: 9900 });

    const attr = await request(app)
      .post(`${API}/products/${id}/attributes`)
      .set(admin)
      .send({ key: 'hemming', label: 'Hem & eyelets', type: 'select', defaultValue: 'none', options: [{ value: 'none', label: 'None' }, { value: 'eyelets', label: 'Eyelets every 50 cm', pricePerUnit: 15000 }] });
    expect(attr.status).toBe(201);
    const badAttr = await request(app).post(`${API}/products/${id}/attributes`).set(admin).send({ key: 'x', label: 'X', type: 'select', options: [] });
    expect(badAttr.status).toBe(422);
    const list = await request(app).get(`${API}/products/${id}/attributes`).set(admin);
    expect(list.body.data).toHaveLength(1);
    const upd = await request(app).patch(`${API}/products/attributes/${attr.body.data._id}`).set(admin).send({ label: 'Finishing' });
    expect(upd.body.data.label).toBe('Finishing');

    const q = await request(app).post(`${API}/pricing/quote`).send({ productId: id, widthMm: 1000, heightMm: 600, quantity: 1, options: { hemming: 'eyelets' } });
    expect(q.status).toBe(200);
    expect(q.body.data.unit.options).toBe(15000);

    const tpl = await request(app)
      .post(`${API}/templates`)
      .set(admin)
      .send({
        name: 'Event banner',
        product: id,
        widthMm: 1000,
        heightMm: 600,
        elements: [
          { id: 'bg', type: 'shape', x: -2, y: -2, width: 1004, height: 604, fill: '#1F2A44' },
          { id: 'title', type: 'text', x: 50, y: 50, width: 900, height: 200, text: 'Welcome {{name}} to {{ event }}', fontFamily: 'Oswald', fontSize: 100, fit: 'shrink' },
        ],
      });
    expect(tpl.status).toBe(201);
    expect(tpl.body.data.placeholders).toEqual(['name', 'event']);

    const outside = await request(app)
      .post(`${API}/templates`)
      .set(admin)
      .send({ name: 'Broken', product: id, widthMm: 1000, heightMm: 600, elements: [{ id: 't', type: 'text', x: 0, y: 0, width: 900, height: 100, text: 'Edge', fontFamily: 'Inter', fontSize: 40 }] });
    expect(outside.status).toBe(422);
    const badFont = await request(app)
      .post(`${API}/templates`)
      .set(admin)
      .send({ name: 'Broken', product: id, widthMm: 1000, heightMm: 600, elements: [{ id: 't', type: 'text', x: 50, y: 50, width: 900, height: 100, text: 'Hi', fontFamily: 'Comic Sans', fontSize: 40 }] });
    expect(badFont.status).toBe(422);

    // DELETE deactivates: hidden from the public, still visible to admins
    expect((await request(app).delete(`${API}/products/${id}`).set(admin)).status).toBe(200);
    expect((await request(app).get(`${API}/products/pvc-banners`)).status).toBe(404);
    const all = await request(app).get(`${API}/products/admin/all?q=banner`).set(admin);
    expect(all.body.data[0].isActive).toBe(false);
  });

  it('admin pricing-rule edits change quotes immediately', async () => {
    const stickers = (await detail('custom-vinyl-stickers')).product;
    const cfg = { productId: stickers._id, widthMm: 50, heightMm: 50, quantity: 25 };
    const before = await request(app).post(`${API}/pricing/quote`).send(cfg);
    expect(before.body.data.discount.percent).toBe(0);

    const rules = await request(app).get(`${API}/pricing/rules`).set(admin);
    const volume = rules.body.data.rules.find((r: { name: string }) => r.name === 'Standard volume discount');
    const tax = rules.body.data.rules.find((r: { type: string; scope: string }) => r.type === 'tax' && r.scope === 'global');

    const overlap = await request(app)
      .patch(`${API}/pricing/rules/${volume._id}`)
      .set(admin)
      .send({ tiers: [{ minQty: 1, maxQty: 60, percent: 10 }, { minQty: 50, percent: 20 }] });
    expect(overlap.status).toBe(422);

    const upd = await request(app)
      .patch(`${API}/pricing/rules/${volume._id}`)
      .set(admin)
      .send({ tiers: [{ minQty: 1, maxQty: 49, percent: 10 }, { minQty: 50, percent: 20 }] });
    expect(upd.status).toBe(200);
    await request(app).patch(`${API}/pricing/rules/${tax._id}`).set(admin).send({ taxRate: 0.12 });

    const after = await request(app).post(`${API}/pricing/quote`).send(cfg);
    expect(after.body.data.discount.percent).toBe(10);
    expect(after.body.data.tax.rate).toBe(0.12);
    expect(after.body.data.total).toBeLessThan(before.body.data.total);

    const created = await request(app)
      .post(`${API}/pricing/rules`)
      .set(admin)
      .send({ name: 'Sticker promo', type: 'volume_discount', scope: 'product', product: stickers._id, priority: 5, tiers: [{ minQty: 1, percent: 30 }] });
    expect(created.status).toBe(201);
    expect((await request(app).post(`${API}/pricing/quote`).send(cfg)).body.data.discount.percent).toBe(30);
    expect((await request(app).delete(`${API}/pricing/rules/${created.body.data._id}`).set(admin)).status).toBe(200);
    expect((await request(app).post(`${API}/pricing/quote`).send(cfg)).body.data.discount.percent).toBe(10);

    const missingTarget = await request(app).post(`${API}/pricing/rules`).set(admin).send({ name: 'x', type: 'volume_discount', scope: 'product', tiers: [{ minQty: 1, percent: 5 }] });
    expect(missingTarget.status).toBe(422);
  });
});
