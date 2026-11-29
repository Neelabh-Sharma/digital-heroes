import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, createUser } from './helpers';
import { bibEl, createProduct, designBody, pngBuffer, textEl } from './s2fixtures';
import { snapshotFromDesign, snapshotFromUploads } from '../src/services/design.service';

let product: Awaited<ReturnType<typeof createProduct>>;
let alice: Awaited<ReturnType<typeof createUser>>;
let bob: Awaited<ReturnType<typeof createUser>>;
let admin: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  product = await createProduct();
  alice = await createUser('customer');
  bob = await createUser('customer');
  admin = await createUser('admin');
});

const authUser = (u: typeof alice) => ({ id: String(u.user._id), role: u.user.role as 'customer' | 'admin', email: u.user.email, name: u.user.name });

describe('designs', () => {
  it('creates, reads, updates (version++), duplicates and archives a design', async () => {
    const res = await request(app).post('/api/v1/designs').set(alice.auth).send(designBody(String(product._id)));
    expect(res.status).toBe(201);
    const d = res.body.data;
    expect(d.version).toBe(1);
    expect(d.placeholders).toEqual(['bib', 'name']);
    expect(d.bleedMm).toBe(3);
    expect(d.thumbnailUrl).toMatch(/\/files\/local\?/);

    const got = await request(app).get(`/api/v1/designs/${d._id}`).set(alice.auth);
    expect(got.status).toBe(200);
    expect(got.body.data.elements).toHaveLength(2);

    const upd = await request(app).patch(`/api/v1/designs/${d._id}`).set(alice.auth).send({ name: 'Renamed', elements: [bibEl()] });
    expect(upd.status).toBe(200);
    expect(upd.body.data.version).toBe(2);
    expect(upd.body.data.placeholders).toEqual(['bib']);

    const stale = await request(app).patch(`/api/v1/designs/${d._id}`).set(alice.auth).send({ name: 'x', version: 1 });
    expect(stale.status).toBe(409);

    const dup = await request(app).post(`/api/v1/designs/${d._id}/duplicate`).set(alice.auth);
    expect(dup.status).toBe(201);
    expect(dup.body.data.name).toBe('Copy of Renamed');

    const list = await request(app).get('/api/v1/designs').set(alice.auth);
    expect(list.body.meta.total).toBe(2);

    const del = await request(app).delete(`/api/v1/designs/${dup.body.data._id}`).set(alice.auth);
    expect(del.status).toBe(200);
    const list2 = await request(app).get('/api/v1/designs').set(alice.auth);
    expect(list2.body.meta.total).toBe(1);
  });

  it('rejects text outside the safe area with 422 DESIGN_OUT_OF_BOUNDS and per-element details', async () => {
    const res = await request(app)
      .post('/api/v1/designs')
      .set(alice.auth)
      .send(designBody(String(product._id), [textEl({ id: 'edge', x: 2, y: 2, width: 60, height: 10 })]));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('DESIGN_OUT_OF_BOUNDS');
    expect(res.body.error.details[0]).toMatchObject({ elementId: 'edge', code: 'OUT_OF_SAFE_AREA', path: 'elements.0' });
  });

  it('uses the rotated bounding box: a box inside the safe area that rotates out of it is rejected', async () => {
    const el = textEl({ id: 'rot', x: 10, y: 40, width: 130, height: 20, rotation: 45 });
    const res = await request(app).post('/api/v1/designs').set(alice.auth).send(designBody(String(product._id), [el]));
    expect(res.status).toBe(422);
    expect(res.body.error.details[0].code).toBe('OUT_OF_SAFE_AREA');
  });

  it('allows shapes into the bleed but not beyond it', async () => {
    const ok = await request(app)
      .post('/api/v1/designs')
      .set(alice.auth)
      .send(designBody(String(product._id), [{ id: 'bg', type: 'shape', x: -3, y: -3, width: 156, height: 106, fill: '#ffcc00' }]));
    expect(ok.status).toBe(201);
    const bad = await request(app)
      .post('/api/v1/designs')
      .set(alice.auth)
      .send(designBody(String(product._id), [{ id: 'bg', type: 'shape', x: -5, y: 0, width: 50, height: 50, fill: '#ffcc00' }]));
    expect(bad.status).toBe(422);
    expect(bad.body.error.details[0].code).toBe('OUT_OF_BLEED_AREA');
  });

  it('rejects fonts not allowed for the product and font sizes outside limits', async () => {
    const restricted = await createProduct({ print: { bleedMm: 3, safeMm: 5, dpi: 150, allowedFonts: ['Inter'], minFontSizePt: 8, maxFontSizePt: 72 } });
    const font = await request(app)
      .post('/api/v1/designs')
      .set(alice.auth)
      .send(designBody(String(restricted._id), [textEl({ fontFamily: 'Oswald' })]));
    expect(font.status).toBe(422);
    expect(font.body.error.details.map((d: { code: string }) => d.code)).toContain('FONT_NOT_ALLOWED');
    const unknown = await request(app)
      .post('/api/v1/designs')
      .set(alice.auth)
      .send(designBody(String(product._id), [textEl({ fontFamily: 'Comic Sans MS' })]));
    expect(unknown.status).toBe(422);
    const size = await request(app)
      .post('/api/v1/designs')
      .set(alice.auth)
      .send(designBody(String(restricted._id), [textEl({ fontSize: 100, fit: 'none' })]));
    expect(size.body.error.details[0].code).toBe('FONT_SIZE_TOO_LARGE');
  });

  it('rejects unsafe colour strings at validation', async () => {
    const res = await request(app)
      .post('/api/v1/designs')
      .set(alice.auth)
      .send(designBody(String(product._id), [textEl({ fill: 'red" onload="alert(1)' })]));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('requires referenced artwork to belong to the owner', async () => {
    const up = await request(app).post('/api/v1/uploads').set(bob.auth).attach('file', await pngBuffer(), 'logo.png');
    expect(up.status).toBe(201);
    const img = { id: 'logo', type: 'image', x: 10, y: 10, width: 40, height: 30, artworkFile: up.body.data._id };
    const res = await request(app).post('/api/v1/designs').set(alice.auth).send(designBody(String(product._id), [img]));
    expect(res.status).toBe(422);
    expect(res.body.error.details[0].code).toBe('ARTWORK_NOT_FOUND');
    const own = await request(app).post('/api/v1/designs').set(bob.auth).send(designBody(String(product._id), [img]));
    expect(own.status).toBe(201);
  });

  it("isolates customers: another customer's design is 404, admins can read", async () => {
    const res = await request(app).post('/api/v1/designs').set(alice.auth).send(designBody(String(product._id)));
    const id = res.body.data._id;
    expect((await request(app).get(`/api/v1/designs/${id}`).set(bob.auth)).status).toBe(404);
    expect((await request(app).patch(`/api/v1/designs/${id}`).set(bob.auth).send({ name: 'hack' })).status).toBe(404);
    expect((await request(app).post(`/api/v1/designs/${id}/preview`).set(bob.auth)).status).toBe(404);
    expect((await request(app).get(`/api/v1/designs/${id}`).set(admin.auth)).status).toBe(200);
    expect((await request(app).get(`/api/v1/designs/${id}`)).status).toBe(401);
  });

  it('preview and exports return signed URLs to watermarked files', async () => {
    const res = await request(app).post('/api/v1/designs').set(alice.auth).send(designBody(String(product._id)));
    const id = res.body.data._id;
    const pv = await request(app).post(`/api/v1/designs/${id}/preview`).set(alice.auth).send({ variables: { bib: '101', name: 'Asha' } });
    expect(pv.status).toBe(200);
    const file = await request(app).get(pv.body.data.url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    for (const format of ['svg', 'pdf', 'png']) {
      const ex = await request(app).get(`/api/v1/designs/${id}/export?format=${format}`).set(alice.auth);
      expect(ex.status).toBe(200);
      expect(ex.body.data.url).toContain(`PROOF.${format}`);
    }
  });

  it('snapshotFromDesign / snapshotFromUploads build immutable render snapshots', async () => {
    const res = await request(app).post('/api/v1/designs').set(alice.auth).send(designBody(String(product._id)));
    const snap = await snapshotFromDesign(res.body.data._id, authUser(alice), { productId: String(product._id), widthMm: 150, heightMm: 100 });
    expect(snap).toMatchObject({ widthMm: 150, bleedMm: 3, dpi: 150, placeholders: ['bib', 'name'] });
    await expect(snapshotFromDesign(res.body.data._id, authUser(bob), { productId: String(product._id), widthMm: 150, heightMm: 100 })).rejects.toMatchObject({ statusCode: 404 });
    await expect(snapshotFromDesign(res.body.data._id, authUser(alice), { productId: String(product._id), widthMm: 160, heightMm: 100 })).rejects.toMatchObject({ statusCode: 422 });

    const up = await request(app).post('/api/v1/uploads').set(alice.auth).field('purpose', 'print-ready').attach('file', await pngBuffer(1200, 800), 'art.png');
    const us = await snapshotFromUploads([up.body.data._id], authUser(alice), { productId: String(product._id), widthMm: 150, heightMm: 100 });
    expect(us.elements[0]).toMatchObject({ type: 'image', x: -3, y: -3, width: 156, height: 106, imageFit: 'contain', artworkFile: up.body.data._id });
    expect(us.assetChecksums[up.body.data._id]).toBe(up.body.data.checksum);
    await expect(snapshotFromUploads([up.body.data._id], authUser(bob), { productId: String(product._id), widthMm: 150, heightMm: 100 })).rejects.toMatchObject({ statusCode: 404 });
  });
});
