/**
 * Loads the binary artwork referenced by a snapshot's image elements (ArtworkFile ids) from
 * private storage. The snapshot was authorised when it was created, so no ownership check here;
 * checksums are compared with the snapshot so a proof can never silently render different bytes.
 */
import { createHash } from 'crypto';
import { Types } from 'mongoose';
import sharp from 'sharp';
import { ArtworkFile } from '../../models/ArtworkFile';
import { storage } from '../storage.service';
import type { DesignSnapshot } from './types';

export type AssetKind = 'png' | 'jpg' | 'svg' | 'pdf' | 'ai';

export interface RenderAsset {
  id: string;
  name: string;
  kind: AssetKind;
  buffer: Buffer;
  /** intrinsic raster size (png/jpg) or SVG viewport size at 96 dpi */
  widthPx?: number;
  heightPx?: number;
  /** page size for PDF / AI */
  pageWidthMm?: number;
  pageHeightMm?: number;
  /** AI files that are PostScript only (no PDF compatibility) cannot be embedded */
  isPostScript?: boolean;
}

export type AssetMap = Map<string, RenderAsset>;

export async function loadAssets(snapshot: DesignSnapshot, warnings: string[]): Promise<AssetMap> {
  const ids = [...new Set(snapshot.elements.filter((e) => e.type === 'image' && e.artworkFile).map((e) => String(e.artworkFile)))];
  const map: AssetMap = new Map();
  if (!ids.length) return map;
  const valid = ids.filter((id) => Types.ObjectId.isValid(id));
  const docs = await ArtworkFile.find({ _id: { $in: valid } }).lean();
  await Promise.all(
    docs.map(async (doc) => {
      const id = String(doc._id);
      if (doc.kind === 'csv') return;
      try {
        let buffer = await storage().get(doc.storage!.bucket, doc.storage!.key);
        const expected = snapshot.assetChecksums?.[id];
        if (expected && createHash('sha256').update(buffer).digest('hex') !== expected) {
          warnings.push(`Artwork "${doc.originalName}" does not match the checksum recorded in the snapshot`);
        }
        let widthPx = doc.meta?.widthPx ?? undefined;
        let heightPx = doc.meta?.heightPx ?? undefined;
        if (doc.kind === 'jpg') {
          // Camera JPEGs: apply the EXIF orientation so PDF (which ignores EXIF) matches what the customer saw.
          const m = await sharp(buffer).metadata();
          if (m.orientation && m.orientation > 1) {
            const r = await sharp(buffer).rotate().jpeg({ quality: 95 }).toBuffer({ resolveWithObject: true });
            buffer = r.data;
            widthPx = r.info.width;
            heightPx = r.info.height;
          }
        }
        map.set(id, {
          id,
          name: doc.originalName,
          kind: doc.kind as AssetKind,
          buffer,
          widthPx,
          heightPx,
          pageWidthMm: doc.meta?.pageWidthMm ?? undefined,
          pageHeightMm: doc.meta?.pageHeightMm ?? undefined,
          isPostScript: doc.kind === 'ai' && !buffer.subarray(0, 1024).toString('latin1').includes('%PDF-'),
        });
      } catch {
        warnings.push(`Artwork "${doc.originalName}" could not be loaded from storage`);
      }
    }),
  );
  const found = new Set(docs.map((d) => String(d._id)));
  for (const id of ids) if (!found.has(id)) warnings.push(`Artwork file ${id} is missing`);
  return map;
}

/** Fit an intrinsic aspect ratio into a box according to imageFit. Returns the drawn rect (local mm). */
export function fitRect(boxW: number, boxH: number, intrinsicW: number | undefined, intrinsicH: number | undefined, mode: string | null | undefined) {
  if (mode === 'stretch' || !intrinsicW || !intrinsicH) return { x: 0, y: 0, w: boxW, h: boxH };
  const s = mode === 'cover' ? Math.max(boxW / intrinsicW, boxH / intrinsicH) : Math.min(boxW / intrinsicW, boxH / intrinsicH);
  const w = intrinsicW * s;
  const h = intrinsicH * s;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}
