import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { app, createUser } from './helpers';
import { createOrderWithProof, createProduct, designBody, pdfBuffer } from './s2fixtures';
import { AuditLog, Design, ProductionFile } from '../src/models';
import { snapshotFromDesign, snapshotFromUploads } from '../src/services/design.service';
import { storage } from '../src/services/storage.service';

let product: Awaited<ReturnType<typeof createProduct>>;
let alice: Awaited<ReturnType<typeof createUser>>;
let admin: Awaited<ReturnType<typeof createUser>>;
let designId: string;

const authUser = (u: typeof alice) => ({ id: String(u.user._id), role: u.user.role as 'customer' | 'admin', email: u.user.email, name: u.user.name });
const PT = 72 / 25.4;

beforeAll(async () => {
  product = await createProduct();
  alice = await createUser('customer');
  admin = await createUser('admin');
  const d = await request(app).post('/api/v1/designs').set(alice.auth).send(designBody(String(product._id)));
  designId = d.body.data._id;
});

async function snapshot() {
  return snapshotFromDesign(designId, authUser(alice), { productId: String(product._id), widthMm: 150, heightMm: 100 });
}

describe('production files', () => {
  it('is locked (423) without an approved proof', async () => {
    const { order, item } = await createOrderWithProof({ customerId: alice.user._id, productId: product._id, snapshot: await snapshot(), approved: false, adminId: admin.user._id });
    const res = await request(app).post(`/api/v1/production/items/${item._id}/generate`).set(admin.auth);
    expect(res.status).toBe(423);
    expect(res.body.error.code).toBe('LOCKED');
    const status = await request(app).get(`/api/v1/production/orders/${order._id}`).set(admin.auth);
    expect(status.body.data.items[0]).toMatchObject({ locked: true, reason: 'Awaiting customer approval of the proof' });
    expect((await request(app).post(`/api/v1/production/orders/${order._id}/generate`).set(admin.auth)).status).toBe(423);
  });

  it('generates PDF + PNG from the approved snapshot with the naming convention', async () => {
    const snap = await snapshot();
    const { order, item, orderNumber } = await createOrderWithProof({ customerId: alice.user._id, productId: product._id, snapshot: snap, approved: true, adminId: admin.user._id });
    // Editing the design after approval must not affect production output.
    await Design.updateOne({ _id: designId }, { $set: { widthMm: 200 } });

    const res = await request(app).post(`/api/v1/production/items/${item._id}/generate`).set(admin.auth);
    expect(res.status).toBe(200);
    const files = res.body.data as { _id: string; kind: string; fileName: string }[];
    expect(files.map((f) => f.kind).sort()).toEqual(['job_ticket', 'print_pdf', 'print_png']);
    const naming = new RegExp(`^${orderNumber}_RUNNING-RACE-BIBS_\\d{8}_ITEM1-PRINT\\.(pdf|png)$`);
    for (const f of files.filter((x) => x.kind !== 'job_ticket')) expect(f.fileName).toMatch(naming);

    const pdfDoc = await ProductionFile.findOne({ orderItem: item._id, kind: 'print_pdf' }).lean();
    expect(pdfDoc!.storage!.bucket).toBe('production');
    expect(pdfDoc!.storage!.key).toBe(`orders/${orderNumber}/${pdfDoc!.fileName}`);
    const pdf = await PDFDocument.load(await storage().get('production', pdfDoc!.storage!.key));
    const page = pdf.getPage(0);
    expect(page.getTrimBox().width).toBeCloseTo(150 * PT, 2);
    expect(page.getBleedBox().width).toBeCloseTo(156 * PT, 2);

    const pngDoc = await ProductionFile.findOne({ orderItem: item._id, kind: 'print_png' }).lean();
    const meta = await sharp(await storage().get('production', pngDoc!.storage!.key)).metadata();
    expect(meta.width).toBe(Math.round((156 / 25.4) * 150));
    expect(meta.height).toBe(Math.round((106 / 25.4) * 150));

    const status = await request(app).get(`/api/v1/production/orders/${order._id}`).set(admin.auth);
    expect(status.body.data.items[0]).toMatchObject({ locked: false });
    expect(status.body.data.items[0].files).toHaveLength(3);
    expect(status.body.data.items[0].files[0].storage).toBeUndefined();

    // Regeneration replaces rather than duplicates.
    await request(app).post(`/api/v1/production/orders/${order._id}/generate`).set(admin.auth).expect(200);
    expect(await ProductionFile.countDocuments({ orderItem: item._id })).toBe(3);
    await Design.updateOne({ _id: designId }, { $set: { widthMm: 150 } });
  });

  it('downloads are admin-only, re-check the proof, count downloads and are audited', async () => {
    const { item } = await createOrderWithProof({ customerId: alice.user._id, productId: product._id, snapshot: await snapshot(), approved: true, adminId: admin.user._id });
    const files = (await request(app).post(`/api/v1/production/items/${item._id}/generate`).set(admin.auth)).body.data;
    const pdf = files.find((f: { kind: string }) => f.kind === 'print_pdf');

    expect((await request(app).get(`/api/v1/production/files/${pdf._id}/download`).set(alice.auth)).status).toBe(403);
    expect((await request(app).get(`/api/v1/production/files/${pdf._id}/download`)).status).toBe(401);
    expect((await request(app).get(`/api/v1/production/orders/${item.order}`).set(alice.auth)).status).toBe(403);
    expect((await request(app).get('/api/v1/production/queue').set(alice.auth)).status).toBe(403);

    const dl = await request(app).get(`/api/v1/production/files/${pdf._id}/download`).set(admin.auth);
    expect(dl.status).toBe(200);
    expect(dl.body.data.fileName).toBe(pdf.fileName);
    const file = await request(app).get(dl.body.data.url);
    expect(file.status).toBe(200);
    expect(file.headers['content-disposition']).toContain(pdf.fileName);
    expect((await ProductionFile.findById(pdf._id).lean())!.downloadCount).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'production.file_downloaded', entityId: pdf._id })).toBe(1);

    const queue = await request(app).get('/api/v1/production/queue').set(admin.auth);
    expect(queue.status).toBe(200);
    expect(queue.body.data.some((o: { items: { orderItemId: string; filesGenerated: boolean }[] }) => o.items.some((i) => i.orderItemId === String(item._id) && i.filesGenerated))).toBe(true);
  });

  it('embeds uploaded PDF artwork as a vector page', async () => {
    const up = await request(app).post('/api/v1/uploads').set(alice.auth).field('purpose', 'print-ready').attach('file', await pdfBuffer(156 * PT, 106 * PT), 'print.pdf');
    const snap = await snapshotFromUploads([up.body.data._id], authUser(alice), { productId: String(product._id), widthMm: 150, heightMm: 100 });
    const { item } = await createOrderWithProof({ customerId: alice.user._id, productId: product._id, snapshot: snap, approved: true, adminId: admin.user._id });
    const res = await request(app).post(`/api/v1/production/items/${item._id}/generate`).set(admin.auth);
    expect(res.status).toBe(200);
    const pdfDoc = await ProductionFile.findOne({ orderItem: item._id, kind: 'print_pdf' }).lean();
    const raw = (await storage().get('production', pdfDoc!.storage!.key)).toString('latin1');
    expect(raw).toMatch(/\/Subtype \/Form/);
    const png = res.body.data.find((f: { kind: string }) => f.kind === 'print_png');
    expect(png.notes).toMatch(/no raster preview/i);
  });
});
