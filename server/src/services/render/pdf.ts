/**
 * PDF back-end (pdf-lib). Every page is trim + bleed (+ optional crop-mark margin) in points with
 * TrimBox / BleedBox set. Text and shapes are written as vector path operators under a
 * transformation matrix (so rotation stays vector); raster images are embedded at native
 * resolution; SVG uploads are rasterised by sharp at the product DPI; PDF / AI (PDF-compatible)
 * uploads are embedded as vector form XObjects.
 *
 * One composer can hold many pages (combined VDP PDF) and embeds each asset only once.
 */
import sharp from 'sharp';
import {
  PDFDocument,
  PDFName,
  type PDFEmbeddedPage,
  type PDFImage,
  type PDFOperator,
  type PDFPage,
  appendBezierCurve,
  clip,
  closePath,
  concatTransformationMatrix,
  drawObject,
  endPath,
  fill,
  fillAndStroke,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setDashPattern,
  setFillingRgbColor,
  setGraphicsState,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  PDFOperatorNames,
  PDFOperator as Op,
} from 'pdf-lib';
import type { AssetMap, RenderAsset } from './assets';
import { toCubic, type Matrix } from './paths';
import { buildScene, cropMarkItems, type DrawItem, type PageGeometry } from './scene';
import type { DesignSnapshot, RenderOptions, TextFitResult } from './types';
import { mmToPx, PT_PER_MM, round } from './units';

const MAX_SVG_RASTER_PX = 8000;

type Embedded = { type: 'image'; obj: PDFImage } | { type: 'page'; obj: PDFEmbeddedPage } | null;

export interface PdfPageResult {
  fits: TextFitResult[];
  warnings: string[];
  geometry: PageGeometry;
}

const n = (v: number) => round(v, 4);

export class PdfComposer {
  private embedded = new Map<string, Promise<Embedded>>();
  private constructor(readonly doc: PDFDocument) {}

  static async create(title?: string) {
    const doc = await PDFDocument.create();
    doc.setProducer('Digital Heroes render engine');
    doc.setCreator('Digital Heroes');
    if (title) doc.setTitle(title);
    return new PdfComposer(doc);
  }

  async addPage(snapshot: DesignSnapshot, assets: AssetMap, opts: RenderOptions = {}): Promise<PdfPageResult> {
    const scene = buildScene(snapshot, assets, { ...opts, vectorPdfAssets: true });
    const g = scene.geometry;
    const page = this.doc.addPage([g.pageW * PT_PER_MM, g.pageH * PT_PER_MM]);
    const pt = (mm: number) => mm * PT_PER_MM;
    page.setMediaBox(0, 0, pt(g.pageW), pt(g.pageH));
    page.setBleedBox(pt(g.margin), pt(g.margin), pt(g.trimW + 2 * g.bleed), pt(g.trimH + 2 * g.bleed));
    page.setTrimBox(pt(g.originX), pt(g.originY), pt(g.trimW), pt(g.trimH));

    const warnings = [...scene.warnings];
    const ops: PDFOperator[] = [pushGraphicsState(), concatTransformationMatrix(PT_PER_MM, 0, 0, -PT_PER_MM, pt(g.originX), pt(g.pageH - g.originY))];
    const gsCache = new Map<number, PDFName>();
    const items: DrawItem[] = [...scene.items, ...(opts.cropMarks ? cropMarkItems(g) : [])];
    for (const item of items) ops.push(...(await this.itemOps(page, item, snapshot, gsCache, warnings)));
    ops.push(popGraphicsState());
    page.pushOperators(...ops);
    return { fits: scene.fits, warnings: [...new Set(warnings)], geometry: g };
  }

  save() {
    return this.doc.save({ useObjectStreams: false });
  }

  private opacityState(page: PDFPage, gsCache: Map<number, PDFName>, opacity: number) {
    const key = round(opacity, 3);
    let name = gsCache.get(key);
    if (!name) {
      const dict = this.doc.context.obj({ Type: 'ExtGState', ca: key, CA: key });
      name = page.node.newExtGState('GS', this.doc.context.register(dict));
      gsCache.set(key, name);
    }
    return setGraphicsState(name);
  }

  private async itemOps(page: PDFPage, item: DrawItem, s: DesignSnapshot, gsCache: Map<number, PDFName>, warnings: string[]): Promise<PDFOperator[]> {
    const m: Matrix = item.matrix;
    const out: PDFOperator[] = [pushGraphicsState(), concatTransformationMatrix(m[0], m[1], m[2], m[3], m[4], m[5])];
    const alpha = item.kind === 'path' ? item.opacity * (item.fill?.a ?? 1) : item.opacity;
    if (alpha < 1) out.push(this.opacityState(page, gsCache, alpha));

    if (item.kind === 'path') {
      for (const c of toCubic(item.cmds)) {
        if (c.type === 'M') out.push(moveTo(n(c.x), n(c.y)));
        else if (c.type === 'L') out.push(lineTo(n(c.x), n(c.y)));
        else if (c.type === 'C') out.push(appendBezierCurve(n(c.x1), n(c.y1), n(c.x2), n(c.y2), n(c.x), n(c.y)));
        else if (c.type === 'Z') out.push(closePath());
      }
      const hasStroke = !!item.stroke && item.strokeWidth > 0;
      if (item.fill) out.push(setFillingRgbColor(item.fill.r, item.fill.g, item.fill.b));
      if (hasStroke) {
        out.push(setStrokingRgbColor(item.stroke!.r, item.stroke!.g, item.stroke!.b), setLineWidth(n(item.strokeWidth)));
        if (item.dash) out.push(setDashPattern(item.dash.map(n), 0));
      }
      // even-odd variants are not exported by pdf-lib's helpers, so build the operator directly
      if (item.fill && hasStroke) out.push(item.evenOdd ? Op.of(PDFOperatorNames.FillEvenOddAndStroke) : fillAndStroke());
      else if (item.fill) out.push(item.evenOdd ? Op.of(PDFOperatorNames.FillEvenOdd) : fill());
      else if (hasStroke) out.push(stroke());
      else out.push(endPath());
    } else {
      const emb = await this.embed(item.asset, item.rect.w, s.dpi, warnings);
      if (emb) {
        if (item.clip) out.push(rectangle(0, 0, n(item.boxW), n(item.boxH)), clip(), endPath());
        const { x, y, w, h } = item.rect;
        // unit square (images) or page box (form XObject) -> rect, flipping back to y-up content
        const sx = emb.type === 'image' ? w : w / emb.obj.width;
        const sy = emb.type === 'image' ? h : h / emb.obj.height;
        out.push(concatTransformationMatrix(n(sx), 0, 0, n(-sy), n(x), n(y + h)));
        const name = page.node.newXObject(emb.type === 'image' ? 'Im' : 'Fm', emb.obj.ref);
        out.push(drawObject(name));
      }
    }
    out.push(popGraphicsState());
    return out;
  }

  /** Embed an asset once per document. SVG uploads are rasterised for the drawn width at product DPI. */
  private embed(asset: RenderAsset, drawnWidthMm: number, dpi: number, warnings: string[]): Promise<Embedded> {
    const key = asset.kind === 'svg' ? `${asset.id}@${Math.round(drawnWidthMm * 10)}` : asset.id;
    let p = this.embedded.get(key);
    if (!p) {
      p = (async (): Promise<Embedded> => {
        try {
          if (asset.kind === 'png') return { type: 'image', obj: await this.doc.embedPng(asset.buffer) };
          if (asset.kind === 'jpg') return { type: 'image', obj: await this.doc.embedJpg(asset.buffer) };
          if (asset.kind === 'svg') {
            const targetW = Math.min(MAX_SVG_RASTER_PX, Math.max(1, mmToPx(drawnWidthMm, dpi || 300)));
            const intrinsic = asset.widthPx || targetW;
            const density = Math.min(2400, Math.max(1, (72 * targetW) / intrinsic));
            const png = await sharp(asset.buffer, { density }).resize({ width: targetW }).png().toBuffer();
            return { type: 'image', obj: await this.doc.embedPng(png) };
          }
          // pdf / ai (PDF-compatible): first page as a vector form XObject
          const [pg] = await this.doc.embedPdf(asset.buffer, [0]);
          return { type: 'page', obj: pg };
        } catch (err) {
          warnings.push(`Artwork "${asset.name}" could not be embedded: ${(err as Error).message}`);
          return null;
        }
      })();
      this.embedded.set(key, p);
    }
    return p;
  }
}
