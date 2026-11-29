/**
 * Server-side render engine - PUBLIC API (contract).
 * Design JSON -> scene (vector paths; text converted to glyph outlines with opentype.js)
 *   -> SVG (mm units) -> PNG via sharp at `density` = DPI
 *   -> PDF via pdf-lib (vector operators, TrimBox/BleedBox, embedded raster / PDF artwork).
 */
import sharp from 'sharp';
import { loadAssets, type AssetMap } from './assets';
import { PdfComposer } from './pdf';
import { buildScene } from './scene';
import { sceneToSvg } from './svg';
import type { DesignSnapshot, RenderOptions, RenderResult } from './types';
import { mmToPx } from './units';

export * from './types';
export { fitText, extractPlaceholders, resolveText, layoutTextPaths, PLACEHOLDER_RE, type TextLayoutFit, type FitLimits } from './text';
export { SUPPORTED_FONTS, FONT_FAMILIES, getFont, familyDef } from './fonts';
export { rotatedBounds } from './paths';
export { loadAssets, type AssetMap } from './assets';
export { PdfComposer } from './pdf';

/** Above this many pixels the PNG is rendered at a reduced DPI (memory guard), with a warning. */
const MAX_PNG_PIXELS = 160_000_000;
const PREVIEW_LONG_EDGE_PX = 1600;

/** Vector SVG of the design (trim + optional bleed). PDF/AI artwork appears as a labelled placeholder. */
export async function renderSvg(snapshot: DesignSnapshot, opts: RenderOptions = {}, assets?: AssetMap): Promise<RenderResult> {
  const warnings: string[] = [];
  const map = assets ?? (await loadAssets(snapshot, warnings));
  const scene = buildScene(snapshot, map, opts);
  const svg = sceneToSvg(scene);
  return {
    buffer: Buffer.from(svg, 'utf8'),
    contentType: 'image/svg+xml',
    pageWidthMm: scene.geometry.pageW,
    pageHeightMm: scene.geometry.pageH,
    fits: scene.fits,
    warnings: [...new Set([...warnings, ...scene.warnings])],
  };
}

/** High-resolution PNG at opts.dpi (default snapshot.dpi), including bleed by default. */
export async function renderPng(snapshot: DesignSnapshot, opts: RenderOptions = {}, assets?: AssetMap): Promise<RenderResult> {
  const warnings: string[] = [];
  const map = assets ?? (await loadAssets(snapshot, warnings));
  const scene = buildScene(snapshot, map, opts);
  const g = scene.geometry;
  let dpi = opts.dpi ?? snapshot.dpi ?? 300;
  const pixels = mmToPx(g.pageW, dpi) * mmToPx(g.pageH, dpi);
  if (pixels > MAX_PNG_PIXELS) {
    const reduced = Math.floor(dpi * Math.sqrt(MAX_PNG_PIXELS / pixels));
    warnings.push(`PNG resolution reduced from ${dpi} to ${reduced} DPI to stay within memory limits; use the PDF for print`);
    dpi = reduced;
  }
  const w = mmToPx(g.pageW, dpi);
  const h = mmToPx(g.pageH, dpi);
  let img = sharp(Buffer.from(sceneToSvg(scene)), { density: dpi, limitInputPixels: false });
  const meta = await img.metadata();
  // librsvg rounds physical sizes itself; enforce the exact contract size if it ever differs.
  if (meta.width !== w || meta.height !== h) img = img.resize(w, h, { fit: 'fill' });
  const buffer = await img.png({ compressionLevel: 6 }).withMetadata({ density: dpi }).toBuffer();
  return {
    buffer,
    contentType: 'image/png',
    widthPx: w,
    heightPx: h,
    pageWidthMm: g.pageW,
    pageHeightMm: g.pageH,
    fits: scene.fits,
    warnings: [...new Set([...warnings, ...scene.warnings])],
  };
}

/** Print-ready PDF: page = trim + bleed, TrimBox/BleedBox set, vector text, embedded images/PDFs. */
export async function renderPdf(snapshot: DesignSnapshot, opts: RenderOptions = {}, assets?: AssetMap): Promise<RenderResult> {
  const warnings: string[] = [];
  const map = assets ?? (await loadAssets(snapshot, warnings));
  const composer = await PdfComposer.create(snapshot.productName);
  const page = await composer.addPage(snapshot, map, opts);
  const buffer = Buffer.from(await composer.save());
  return {
    buffer,
    contentType: 'application/pdf',
    pageWidthMm: page.geometry.pageW,
    pageHeightMm: page.geometry.pageH,
    fits: page.fits,
    warnings: [...new Set([...warnings, ...page.warnings])],
  };
}

/** Customer proof preview PNG (~1600px long edge) with trim/safe guides and a watermark. */
export async function renderProofPreview(snapshot: DesignSnapshot, opts: RenderOptions = {}, assets?: AssetMap): Promise<RenderResult> {
  const bleed = opts.includeBleed === false ? 0 : snapshot.bleedMm;
  const longEdgeMm = Math.max(snapshot.widthMm, snapshot.heightMm) + 2 * bleed;
  const dpi = opts.dpi ?? (PREVIEW_LONG_EDGE_PX / longEdgeMm) * 25.4;
  return renderPng(snapshot, { showGuides: true, watermark: 'PROOF', ...opts, dpi, cropMarks: false }, assets);
}
