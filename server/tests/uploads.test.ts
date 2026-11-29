import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { app, createUser } from './helpers';
import { pdfBuffer, pngBuffer, SAFE_SVG } from './s2fixtures';
import { storage } from '../src/services/storage.service';
import { ArtworkFile } from '../src/models';

let alice: Awaited<ReturnType<typeof createUser>>;
let bob: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  alice = await createUser('customer');
  bob = await createUser('customer');
});

const upload = (u: typeof alice, buf: Buffer, name: string, purpose?: string) => {
  const r = request(app).post('/api/v1/uploads').set(u.auth);
  if (purpose) r.field('purpose', purpose);
  return r.attach('file', buf, name);
};

describe('uploads', () => {
  it('accepts a PNG with metadata, checksum, private original and signed preview', async () => {
    const buf = await pngBuffer(400, 300);
    const res = await upload(alice, buf, 'logo.png');
    expect(res.status).toBe(201);
    const f = res.body.data;
    expect(f).toMatchObject({ kind: 'png', mimeType: 'image/png', purpose: 'design-asset', sizeBytes: buf.length });
    expect(f.meta).toMatchObject({ widthPx: 400, heightPx: 300 });
    expect(f.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(f.preview.supported).toBe(true);
    expect(f.storage).toBeUndefined();
    expect(f.warnings.join(' ')).toMatch(/below 150 DPI at 100mm/);
    const doc = await ArtworkFile.findById(f._id).lean();
    expect(doc!.storage!.key).toBe(`users/${alice.user._id}/${f._id}/original.png`);
    expect((await storage().get(doc!.storage!.bucket, doc!.storage!.key)).equals(buf)).toBe(true);
    const prev = await request(app).get(f.previewUrl);
    expect(prev.status).toBe(200);
    expect((await sharp(prev.body).metadata()).width).toBeLessThanOrEqual(1200);
  });

  it('a large JPEG has no low-resolution warning and its preview is capped at 1200px', async () => {
    const jpg = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#336699' } }).jpeg().toBuffer();
    const res = await upload(alice, jpg, 'photo.JPEG', 'print-ready');
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ kind: 'jpg', purpose: 'print-ready', warnings: [] });
    expect(res.body.data.preview.widthPx).toBe(1200);
  });

  it('accepts a safe SVG and renders a preview', async () => {
    const res = await upload(alice, SAFE_SVG, 'badge.svg');
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ kind: 'svg', mimeType: 'image/svg+xml' });
    expect(res.body.data.meta.widthPx).toBe(200);
    expect(res.body.data.preview.supported).toBe(true);
  });

  it('accepts a PDF with page count/size and an honest no-preview note', async () => {
    const res = await upload(alice, await pdfBuffer(425.2, 283.5, 2), 'print.pdf', 'print-ready');
    expect(res.status).toBe(201);
    const f = res.body.data;
    expect(f.kind).toBe('pdf');
    expect(f.meta).toMatchObject({ pageCount: 2, pageWidthMm: 150, pageHeightMm: 100 });
    expect(f.preview.supported).toBe(false);
    expect(f.preview.note).toMatch(/No raster preview/);
    expect(f.previewUrl).toBeUndefined();
    expect(f.warnings.join(' ')).toMatch(/2 pages/);
  });

  it('accepts PDF-compatible and PostScript AI files', async () => {
    const pdfAi = await upload(alice, await pdfBuffer(), 'logo.ai');
    expect(pdfAi.status).toBe(201);
    expect(pdfAi.body.data.kind).toBe('ai');
    const ps = Buffer.from('%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 283 142\n%%EndComments\nshowpage\n');
    const psAi = await upload(alice, ps, 'legacy.ai');
    expect(psAi.status).toBe(201);
    expect(psAi.body.data.preview.note).toMatch(/PostScript/);
    expect(psAi.body.data.meta.pageWidthMm).toBeCloseTo(99.8, 0);
  });

  it('rejects spoofed extensions and unknown types with 415', async () => {
    const pdfAsPng = await upload(alice, await pdfBuffer(), 'image.png');
    expect(pdfAsPng.status).toBe(415);
    expect(pdfAsPng.body.error.message).toMatch(/does not match/);
    const pngAsPdf = await upload(alice, await pngBuffer(), 'doc.pdf');
    expect(pngAsPdf.status).toBe(415);
    const exe = await upload(alice, Buffer.from('MZ\x90\x00binary'), 'tool.exe');
    expect(exe.status).toBe(415);
    const fakeSvg = await upload(alice, Buffer.from('hello world'), 'x.svg');
    expect(fakeSvg.status).toBe(415);
  });

  it('rejects malicious SVGs', async () => {
    const bad = [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" onload="alert(1)"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><a xlink:href="javascript:alert(1)"><rect width="5" height="5"/></a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png" width="5" height="5"/></svg>',
      '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"><text>&x;</text></svg>',
    ];
    for (const svg of bad) {
      const res = await upload(alice, Buffer.from(svg), 'evil.svg');
      expect(res.status, svg).toBe(415);
    }
    expect(await ArtworkFile.countDocuments({ originalName: 'evil.svg' })).toBe(0);
  });

  it('isolates uploads per customer and soft-deletes', async () => {
    const res = await upload(alice, await pngBuffer(), 'mine.png');
    const id = res.body.data._id;
    expect((await request(app).get(`/api/v1/uploads/${id}`).set(bob.auth)).status).toBe(404);
    expect((await request(app).delete(`/api/v1/uploads/${id}`).set(bob.auth)).status).toBe(404);
    const bobList = await request(app).get('/api/v1/uploads').set(bob.auth);
    expect(bobList.body.data.find((f: { _id: string }) => f._id === id)).toBeUndefined();
    expect((await request(app).get(`/api/v1/uploads/${id}`).set(alice.auth)).status).toBe(200);
    expect((await request(app).delete(`/api/v1/uploads/${id}`).set(alice.auth)).status).toBe(200);
    expect((await request(app).get(`/api/v1/uploads/${id}`).set(alice.auth)).status).toBe(404);
    expect((await ArtworkFile.findById(id).lean())!.deletedAt).toBeTruthy();
    expect((await request(app).post('/api/v1/uploads').attach('file', await pngBuffer(), 'a.png')).status).toBe(401);
  });
});
