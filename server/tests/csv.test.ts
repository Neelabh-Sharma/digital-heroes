import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, createUser } from './helpers';
import { createOrderWithProof, createProduct, designBody } from './s2fixtures';
import { drainJobs } from '../src/jobs';
import { CSVJob, CSVJobRow } from '../src/models';
import { attachCsvJobToOrderItem, cloneCsvJob, sampleVariables } from '../src/services/csv.service';
import { snapshotFromDesign } from '../src/services/design.service';
import { storage } from '../src/services/storage.service';

let product: Awaited<ReturnType<typeof createProduct>>;
let alice: Awaited<ReturnType<typeof createUser>>;
let bob: Awaited<ReturnType<typeof createUser>>;
let admin: Awaited<ReturnType<typeof createUser>>;
let designId: string;
let jobId: string;

const authUser = (u: typeof alice) => ({ id: String(u.user._id), role: u.user.role as 'customer' | 'admin', email: u.user.email, name: u.user.name });

const CSV = [
  '﻿Bib No,Full Name',
  '101,Asha Rao',
  '102,',
  '101,Dup Person',
  `103,${'W'.repeat(150)}`,
  '104,Zoë Ünal',
  '105,名前',
  '',
].join('\n');

const uploadCsv = (u: typeof alice, csv: string, design = designId) =>
  request(app).post('/api/v1/csv/jobs').set(u.auth).field('designId', design).attach('file', Buffer.from(csv), 'runners.csv');

beforeAll(async () => {
  product = await createProduct();
  alice = await createUser('customer');
  bob = await createUser('customer');
  admin = await createUser('admin');
  const d = await request(app).post('/api/v1/designs').set(alice.auth).send(designBody(String(product._id)));
  designId = d.body.data._id;
});

describe('CSV variable data', () => {
  it('parses the CSV (BOM, empty lines) and suggests a mapping', async () => {
    const res = await uploadCsv(alice, CSV);
    expect(res.status).toBe(201);
    const job = res.body.data;
    jobId = job._id;
    expect(job.status).toBe('uploaded');
    expect(job.columns).toEqual(['Bib No', 'Full Name']);
    expect(job.placeholders).toEqual(['bib', 'name']);
    expect(job.stats.total).toBe(6);
    expect(job.suggestedMapping).toEqual({ bib: 'Bib No', name: 'Full Name' });
  });

  it('rejects prototype-polluting headers and non-owners designs', async () => {
    const bad = await uploadCsv(alice, '__proto__,name\n1,2\n');
    expect(bad.status).toBe(422);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const foreign = await uploadCsv(bob, CSV);
    expect(foreign.status).toBe(404);
  });

  it('validates rows: missing values, duplicates, overflow and missing glyphs', async () => {
    const res = await request(app)
      .patch(`/api/v1/csv/jobs/${jobId}/mapping`)
      .set(alice.auth)
      .send({ mapping: { bib: 'Bib No', name: 'Full Name' }, uniqueColumn: 'Bib No' });
    expect(res.status).toBe(200);
    const { stats, status } = res.body.data;
    expect(status).toBe('validated');
    expect(stats).toMatchObject({ total: 6, valid: 2, invalid: 4, missing: 1, duplicates: 1, overflow: 1 });
    const rows = (await request(app).get(`/api/v1/csv/jobs/${jobId}/rows?status=invalid`).set(alice.auth)).body.data;
    const codes = (i: number) => rows.find((r: { rowIndex: number }) => r.rowIndex === i).issues.map((x: { code: string }) => x.code);
    expect(codes(2)).toContain('MISSING_VALUE');
    expect(codes(3)).toContain('DUPLICATE');
    expect(codes(4)).toContain('TEXT_OVERFLOW');
    expect(codes(6)).toContain('INVALID_CHARACTERS');
    const valid = (await request(app).get(`/api/v1/csv/jobs/${jobId}/rows?status=valid`).set(alice.auth)).body.data;
    expect(valid.map((r: { rowIndex: number }) => r.rowIndex)).toEqual([1, 5]);
    expect(valid[0].fit.bib).toBeGreaterThan(0);
    expect(await sampleVariables(jobId)).toEqual({ bib: '101', name: 'Asha Rao' });
  });

  it('rejects mappings to unknown columns', async () => {
    const res = await request(app).patch(`/api/v1/csv/jobs/${jobId}/mapping`).set(alice.auth).send({ mapping: { bib: 'Nope', name: 'Full Name' } });
    expect(res.status).toBe(422);
    // restore
    await request(app).patch(`/api/v1/csv/jobs/${jobId}/mapping`).set(alice.auth).send({ mapping: { bib: 'Bib No', name: 'Full Name' }, uniqueColumn: 'Bib No' });
  });

  it('renders at most three watermarked previews', async () => {
    const res = await request(app).post(`/api/v1/csv/jobs/${jobId}/preview`).set(alice.auth).send({});
    expect(res.status).toBe(200);
    expect(res.body.data.previews.map((p: { rowIndex: number }) => p.rowIndex)).toEqual([1, 5]);
    expect((await request(app).get(res.body.data.previews[0].url)).status).toBe(200);
  });

  it('enforces ownership and admin-only processing', async () => {
    expect((await request(app).get(`/api/v1/csv/jobs/${jobId}`).set(bob.auth)).status).toBe(404);
    expect((await request(app).get(`/api/v1/csv/jobs/${jobId}/rows`).set(bob.auth)).status).toBe(404);
    expect((await request(app).post(`/api/v1/csv/jobs/${jobId}/process`).set(alice.auth)).status).toBe(403);
    expect((await request(app).get(`/api/v1/csv/jobs/${jobId}/download`).set(alice.auth)).status).toBe(403);
    // admin, but no order item with an approved proof yet
    expect((await request(app).post(`/api/v1/csv/jobs/${jobId}/process`).set(admin.auth)).status).toBe(423);
  });

  it('generates a ZIP with one PDF per valid row, a combined PDF and report.csv after proof approval', async () => {
    const snapshot = await snapshotFromDesign(designId, authUser(alice), { productId: String(product._id), widthMm: 150, heightMm: 100 });
    const { order, item, orderNumber } = await createOrderWithProof({ customerId: alice.user._id, productId: product._id, snapshot, approved: true, adminId: admin.user._id });
    await expect(attachCsvJobToOrderItem(jobId, String(order._id), String(item._id), authUser(bob))).rejects.toMatchObject({ statusCode: 404 });
    await attachCsvJobToOrderItem(jobId, String(order._id), String(item._id), authUser(alice));

    const res = await request(app).post(`/api/v1/csv/jobs/${jobId}/process`).set(admin.auth);
    expect(res.status).toBe(202);
    expect(res.body.data.status).toBe('queued');
    await drainJobs();
    const job = await CSVJob.findById(jobId).lean();
    expect(job!.status).toBe('completed');
    expect(job!.stats!.generated).toBe(2);
    expect(job!.progress).toBe(100);
    const generated = await CSVJobRow.find({ job: jobId, status: 'generated' }).lean();
    expect(generated).toHaveLength(2);
    expect(generated[0].output!.fileName).toMatch(new RegExp(`^${orderNumber}_RUNNING-RACE-BIBS_\\d{8}_ROW-0001-101\\.pdf$`));

    const dl = await request(app).get(`/api/v1/csv/jobs/${jobId}/download`).set(admin.auth);
    expect(dl.status).toBe(200);
    const zip = await storage().get(job!.outputs!.zip!.bucket!, job!.outputs!.zip!.key!);
    expect(zip.subarray(0, 2).toString()).toBe('PK');
    const names = new Set([...zip.toString('latin1').matchAll(/(rows\/[A-Z0-9_-]+\.pdf|report\.csv|[A-Z0-9_-]+VDP-COMBINED\.pdf)/g)].map((m) => m[1]));
    expect([...names].filter((n) => n.startsWith('rows/'))).toHaveLength(2);
    expect(names.has('report.csv')).toBe(true);
    expect([...names].some((n) => n.endsWith('VDP-COMBINED.pdf'))).toBe(true);
  });

  it('clones a job for reorders', async () => {
    const id = await cloneCsvJob(jobId);
    const clone = await CSVJob.findById(id).lean();
    expect(clone).toMatchObject({ status: 'validated', columns: ['Bib No', 'Full Name'] });
    expect(clone!.order).toBeUndefined();
    expect(await CSVJobRow.countDocuments({ job: id })).toBe(6);
    expect(await CSVJobRow.countDocuments({ job: id, status: 'generated' })).toBe(0);
  });
});
