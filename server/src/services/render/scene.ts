/**
 * Scene builder: turns a DesignSnapshot into an ordered list of resolution-independent draw items
 * (vector paths, images, placeholders) in design space (mm, y-down, origin = trim top-left).
 * The SVG and PDF back-ends both consume this, so screen proofs and print files cannot diverge.
 */
import { fitRect, type AssetMap, type RenderAsset } from './assets';
import { parseColor, type Rgba } from './color';
import { getFont } from './fonts';
import { ellipsePath, elementMatrix, IDENTITY, multiply, rectPath, rotateM, translateM, type Matrix, type PathCmd } from './paths';
import { layoutTextPaths } from './text';
import type { DesignSnapshot, ElementSnapshot, RenderOptions, TextFitResult } from './types';
import { MM_PER_INCH } from './units';

export interface PathItem {
  kind: 'path';
  matrix: Matrix;
  cmds: PathCmd[];
  fill: Rgba | null;
  stroke: Rgba | null;
  strokeWidth: number;
  opacity: number;
  dash?: number[];
  evenOdd?: boolean;
}

export interface ImageItem {
  kind: 'image';
  matrix: Matrix;
  /** element box size (local) */
  boxW: number;
  boxH: number;
  /** fitted draw rect in local space */
  rect: { x: number; y: number; w: number; h: number };
  clip: boolean;
  asset: RenderAsset;
  opacity: number;
  elementId: string;
}

export type DrawItem = PathItem | ImageItem;

export interface PageGeometry {
  trimW: number;
  trimH: number;
  bleed: number; // bleed drawn on the page (0 when includeBleed = false)
  margin: number; // crop-mark margin outside the bleed box
  pageW: number;
  pageH: number;
  /** offset of the trim origin from the page top-left (mm) */
  originX: number;
  originY: number;
}

export const CROP_MARK_MARGIN_MM = 10;

export function pageGeometry(s: DesignSnapshot, opts: RenderOptions & { cropMarks?: boolean }): PageGeometry {
  const bleed = opts.includeBleed === false ? 0 : Math.max(0, s.bleedMm ?? 0);
  const margin = opts.cropMarks ? CROP_MARK_MARGIN_MM : 0;
  return {
    trimW: s.widthMm,
    trimH: s.heightMm,
    bleed,
    margin,
    pageW: s.widthMm + 2 * bleed + 2 * margin,
    pageH: s.heightMm + 2 * bleed + 2 * margin,
    originX: bleed + margin,
    originY: bleed + margin,
  };
}

const GUIDE_TRIM = parseColor('#e11d48');
const GUIDE_SAFE = parseColor('#0f9d58');
const GUIDE_SHAPE = parseColor('#2563eb');
const BLACK = parseColor('#000000');
const WHITE = parseColor('#ffffff');
const PLACEHOLDER_FILL = parseColor('#e5e7eb');
const PLACEHOLDER_STROKE = parseColor('#9ca3af');

export interface SceneOptions extends RenderOptions {
  /** true when the back-end can embed PDF pages as vectors (PDF output) */
  vectorPdfAssets?: boolean;
}

export interface Scene {
  geometry: PageGeometry;
  items: DrawItem[];
  fits: TextFitResult[];
  warnings: string[];
}

function sortedElements(elements: ElementSnapshot[]) {
  return elements.map((el, i) => ({ el, i })).sort((a, b) => (a.el.zIndex ?? 0) - (b.el.zIndex ?? 0) || a.i - b.i).map((x) => x.el);
}

function label(el: ElementSnapshot) {
  return el.name ? `"${el.name}"` : `#${el.id}`;
}

/** Text drawn as glyph paths (used for placeholders and watermark). */
function textItem(text: string, matrix: Matrix, w: number, h: number, sizePt: number, fill: Rgba | null, opacity: number, weight = 700): PathItem {
  const { cmds } = layoutTextPaths(
    { id: 'aux', text, fontFamily: 'Inter', fontWeight: weight, fontSize: sizePt, width: w, height: h, align: 'center', verticalAlign: 'middle', fit: 'shrink', minFontSize: 1, lineHeight: 1.15 },
    null,
  );
  return { kind: 'path', matrix, cmds, fill, stroke: null, strokeWidth: 0, opacity };
}

function placeholderItems(el: ElementSnapshot, matrix: Matrix, text: string): DrawItem[] {
  const sw = Math.max(0.2, Math.min(el.width, el.height) / 120);
  const box: PathItem = { kind: 'path', matrix, cmds: rectPath(0, 0, el.width, el.height), fill: PLACEHOLDER_FILL, stroke: PLACEHOLDER_STROKE, strokeWidth: sw, opacity: 1, dash: [sw * 6, sw * 4] };
  const size = Math.max(4, Math.min(el.width, el.height) * 0.6);
  return [box, textItem(text, matrix, el.width * 0.9, el.height * 0.9, size, parseColor('#4b5563'), 1, 400)].map((it, i) =>
    i === 1 ? { ...it, matrix: multiply(matrix, translateM(el.width * 0.05, el.height * 0.05)) } : it,
  );
}

export function buildScene(s: DesignSnapshot, assets: AssetMap, opts: SceneOptions = {}): Scene {
  const geometry = pageGeometry(s, opts);
  const items: DrawItem[] = [];
  const fits: TextFitResult[] = [];
  const warnings: string[] = [];
  const b = geometry.bleed;

  // Background covers the full bleed box.
  const bg = parseColor(s.background);
  if (bg) items.push({ kind: 'path', matrix: IDENTITY, cmds: rectPath(-b, -b, s.widthMm + 2 * b, s.heightMm + 2 * b), fill: bg, stroke: null, strokeWidth: 0, opacity: 1 });

  const minDpi = Math.min(150, s.dpi || 150);
  for (const el of sortedElements(s.elements)) {
    const matrix = elementMatrix(el);
    const opacity = el.opacity ?? 1;
    if (opacity <= 0) continue;

    if (el.type === 'text') {
      const { cmds, fit } = layoutTextPaths(el as never, opts.variables);
      fits.push({ elementId: el.id, requestedSize: fit.requestedSize, finalSize: fit.finalSize, overflow: fit.overflow });
      if (fit.overflow) warnings.push(`Text ${label(el)} overflows its box at ${fit.finalSize}pt`);
      if (fit.missingChars.length) warnings.push(`Text ${label(el)} uses characters not available in ${fit.fontFamily}: ${fit.missingChars.join(' ')}`);
      if (fit.fontSubstituted) {
        const f = getFont(el.fontFamily, el.fontWeight);
        warnings.push(`Font ${el.fontFamily ?? ''} ${el.fontWeight ?? 400} unavailable for ${label(el)}; rendered with ${f.family} ${f.weight}`);
      }
      if (cmds.length) items.push({ kind: 'path', matrix, cmds, fill: parseColor(el.fill ?? '#111111'), stroke: null, strokeWidth: 0, opacity });
      continue;
    }

    if (el.type === 'shape') {
      const cmds = el.shape === 'ellipse' ? ellipsePath(0, 0, el.width, el.height) : rectPath(0, 0, el.width, el.height, el.cornerRadius ?? 0);
      const sw = el.strokeWidth ?? 0;
      const stroke = sw > 0 ? parseColor(el.stroke ?? undefined) : null;
      const fill = parseColor(el.fill ?? undefined);
      if (fill || stroke) items.push({ kind: 'path', matrix, cmds, fill, stroke, strokeWidth: sw, opacity });
      continue;
    }

    // image
    const asset = el.artworkFile ? assets.get(String(el.artworkFile)) : undefined;
    if (!asset) {
      warnings.push(`Image ${label(el)} has no artwork file`);
      items.push(...placeholderItems(el, matrix, 'Missing artwork'));
      continue;
    }
    const isVector = asset.kind === 'pdf' || asset.kind === 'ai';
    if (isVector && (asset.isPostScript || !opts.vectorPdfAssets)) {
      warnings.push(
        asset.isPostScript
          ? `"${asset.name}" is a PostScript-only Illustrator file: it cannot be embedded automatically and needs manual prepress`
          : `"${asset.name}" is PDF/AI artwork: no raster preview is generated; it is embedded as vector artwork in the print PDF`,
      );
      items.push(...placeholderItems(el, matrix, asset.isPostScript ? `${asset.name}\n(PostScript AI - manual prepress)` : `${asset.name}\n(vector PDF - see print PDF)`));
      continue;
    }
    const iw = isVector ? asset.pageWidthMm : asset.widthPx;
    const ih = isVector ? asset.pageHeightMm : asset.heightPx;
    const rect = fitRect(el.width, el.height, iw, ih, el.imageFit);
    if (isVector && asset.pageWidthMm && Math.abs(rect.w - asset.pageWidthMm) > 0.5) {
      warnings.push(`"${asset.name}" page (${asset.pageWidthMm.toFixed(1)} x ${(asset.pageHeightMm ?? 0).toFixed(1)} mm) was scaled to ${rect.w.toFixed(1)} x ${rect.h.toFixed(1)} mm`);
    }
    if ((asset.kind === 'png' || asset.kind === 'jpg') && asset.widthPx && rect.w > 0) {
      const effective = Math.round(asset.widthPx / (rect.w / MM_PER_INCH));
      if (effective < minDpi) warnings.push(`Image "${asset.name}" prints at only ${effective} DPI at ${rect.w.toFixed(0)}mm wide (minimum ${minDpi} DPI recommended)`);
    }
    items.push({ kind: 'image', matrix, boxW: el.width, boxH: el.height, rect, clip: el.imageFit === 'cover', asset, opacity, elementId: el.id });
  }

  if (opts.showGuides) items.push(...guideItems(s, geometry));
  if (opts.watermark) items.push(...watermarkItems(opts.watermark, geometry));
  return { geometry, items, fits, warnings };
}

/** Bleed overlay + trim, safe and product-shape guides (proofs only, never on print files). */
function guideItems(s: DesignSnapshot, g: PageGeometry): DrawItem[] {
  const w = s.widthMm;
  const h = s.heightMm;
  const lw = Math.max(0.15, Math.max(g.pageW, g.pageH) / 450);
  const out: DrawItem[] = [];
  if (g.bleed > 0) {
    out.push({
      kind: 'path',
      matrix: IDENTITY,
      cmds: [...rectPath(-g.bleed, -g.bleed, w + 2 * g.bleed, h + 2 * g.bleed), ...rectPath(0, 0, w, h)],
      fill: WHITE,
      stroke: null,
      strokeWidth: 0,
      opacity: 0.55,
      evenOdd: true,
    });
  }
  out.push({ kind: 'path', matrix: IDENTITY, cmds: rectPath(0, 0, w, h), fill: null, stroke: GUIDE_TRIM, strokeWidth: lw, opacity: 1 });
  const safe = s.safeMm ?? 0;
  if (safe > 0 && w > 2 * safe && h > 2 * safe) {
    out.push({ kind: 'path', matrix: IDENTITY, cmds: rectPath(safe, safe, w - 2 * safe, h - 2 * safe), fill: null, stroke: GUIDE_SAFE, strokeWidth: lw, opacity: 1, dash: [lw * 6, lw * 4] });
  }
  if (s.shape === 'circle') {
    out.push({ kind: 'path', matrix: IDENTITY, cmds: ellipsePath(0, 0, w, h), fill: null, stroke: GUIDE_SHAPE, strokeWidth: lw, opacity: 1, dash: [lw * 3, lw * 3] });
  } else if (s.shape === 'rounded' && (s.cornerRadiusMm ?? 0) > 0) {
    out.push({ kind: 'path', matrix: IDENTITY, cmds: rectPath(0, 0, w, h, s.cornerRadiusMm), fill: null, stroke: GUIDE_SHAPE, strokeWidth: lw, opacity: 1, dash: [lw * 3, lw * 3] });
  }
  return out;
}

/** Repeated diagonal watermark across the whole page. */
function watermarkItems(text: string, g: PageGeometry): DrawItem[] {
  const out: DrawItem[] = [];
  const tile = Math.max(g.pageW, g.pageH) / 2.2;
  const tileH = tile * 0.35;
  const sizePt = (tileH / (25.4 / 72)) * 0.9;
  const left = -g.originX;
  const top = -g.originY;
  const fill = parseColor('#1f2937');
  for (let ty = top - tile; ty < top + g.pageH + tile; ty += tile * 0.6) {
    for (let tx = left - tile; tx < left + g.pageW + tile; tx += tile * 1.05) {
      const m = multiply(translateM(tx + tile / 2, ty + tileH / 2), multiply(rotateM(-30), translateM(-tile / 2, -tileH / 2)));
      out.push(textItem(text, m, tile, tileH, sizePt, fill, 0.13));
    }
  }
  return out;
}

/** Printer's crop marks at the trim corners, drawn in the margin outside the bleed box. */
export function cropMarkItems(g: PageGeometry): PathItem[] {
  if (!g.margin) return [];
  const w = g.trimW;
  const h = g.trimH;
  const off = g.bleed + 1; // start just outside the bleed
  const len = g.margin - 2;
  const cmds: PathCmd[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number) => cmds.push({ type: 'M', x: x1, y: y1 }, { type: 'L', x: x2, y: y2 });
  for (const x of [0, w]) {
    line(x, -off, x, -off - len);
    line(x, h + off, x, h + off + len);
  }
  for (const y of [0, h]) {
    line(-off, y, -off - len, y);
    line(w + off, y, w + off + len, y);
  }
  return [{ kind: 'path', matrix: IDENTITY, cmds, fill: null, stroke: BLACK, strokeWidth: 0.1, opacity: 1 }];
}
