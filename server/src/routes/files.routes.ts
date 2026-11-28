/**
 * Local-storage signed URL endpoint (development/tests only).
 * In production (Supabase driver) signed URLs point directly at Supabase and this route 404s.
 */
import { Router } from 'express';
import path from 'path';
import { localDriver } from '../services/storage.service';
import { ApiError } from '../utils/ApiError';

const r = Router();

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.csv': 'text/csv',
  '.ai': 'application/postscript',
  '.json': 'application/json',
};

r.get('/local', async (req, res) => {
  const local = localDriver();
  if (!local) throw ApiError.notFound('Route');
  const { bucket, key, exp, sig, dl } = req.query as Record<string, string>;
  if (!bucket || !key || !sig || !local.verifySignature(bucket, key, Number(exp), sig, dl ?? '')) {
    throw new ApiError(403, 'SIGNATURE_INVALID', 'Link is invalid or has expired');
  }
  const buf = await local.get(bucket, key);
  const ext = path.extname(key).toLowerCase();
  res.setHeader('Content-Type', CONTENT_TYPES[ext] ?? 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // SVGs are served as attachments to prevent script execution in the API origin.
  if (dl || ext === '.svg') res.setHeader('Content-Disposition', `attachment; filename="${(dl || path.basename(key)).replace(/"/g, '')}"`);
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(buf);
});

export default r;
