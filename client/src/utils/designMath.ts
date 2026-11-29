/**
 * Pure geometry for the designer (no React / Konva imports, so it is trivially unit-testable).
 *
 * Coordinate model (shared with the server renderer, see docs/BUILD_CONTRACT.md):
 *  - millimetres; origin (0,0) = top-left of the TRIM box
 *  - bleed box = [-bleed, w + bleed], safe box = [safe, w - safe]
 *  - element (x, y, width, height) = the UNROTATED box; rotation (deg, clockwise) is about the box centre
 *  - Konva nodes are positioned at the box centre with offset = (w/2, h/2), so node.x/y == centre
 */
import type { DesignElement } from '@/types/api';

export const MM_PER_INCH = 25.4;
export const PT_TO_MM = MM_PER_INCH / 72; // 1pt = 0.3528mm
/** CSS reference pixel: 96px per inch -> 1mm = 3.7795px ("100%" zoom = physical size on a typical screen). */
export const CSS_PX_PER_MM = 96 / MM_PER_INCH;
/** Geometry tolerance (mm) used by containment checks so float noise never flags an element. */
export const EPS_MM = 0.01;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}

/** Print geometry + typography limits for the current product / size. */
export interface PrintContext {
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  safeMm: number;
  dpi: number;
  shape: 'rect' | 'rounded' | 'circle';
  cornerRadiusMm: number;
  minFontSizePt: number;
  maxFontSizePt: number;
  /** empty = all designer fonts allowed */
  allowedFonts: string[];
}

export const ptToMm = (pt: number) => pt * PT_TO_MM;
export const mmToPt = (mm: number) => mm / PT_TO_MM;
export const degToRad = (deg: number) => (deg * Math.PI) / 180;
export const radToDeg = (rad: number) => (rad * 180) / Math.PI;
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** Round to 0.01mm - the precision we persist. */
export const round2 = (v: number) => Math.round(v * 100) / 100;

/** Normalise any angle to (-180, 180]. */
export function normalizeRotation(deg: number): number {
  let r = deg % 360;
  if (r > 180) r -= 360;
  if (r <= -180) r += 360;
  return round2(r);
}

export const trimBox = (c: Pick<PrintContext, 'widthMm' | 'heightMm'>): Rect => ({ x: 0, y: 0, width: c.widthMm, height: c.heightMm });
export const bleedBox = (c: Pick<PrintContext, 'widthMm' | 'heightMm' | 'bleedMm'>): Rect => ({
  x: -c.bleedMm,
  y: -c.bleedMm,
  width: c.widthMm + 2 * c.bleedMm,
  height: c.heightMm + 2 * c.bleedMm,
});
export const safeBox = (c: Pick<PrintContext, 'widthMm' | 'heightMm' | 'safeMm'>): Rect => ({
  x: c.safeMm,
  y: c.safeMm,
  width: Math.max(0, c.widthMm - 2 * c.safeMm),
  height: Math.max(0, c.heightMm - 2 * c.safeMm),
});

/** Print-area rule: text must stay in the safe box, images/shapes in the bleed box. */
export function allowedBoxFor(type: DesignElement['type'], c: PrintContext): Rect {
  return type === 'text' ? safeBox(c) : bleedBox(c);
}

type Geometry = Pick<DesignElement, 'x' | 'y' | 'width' | 'height' | 'rotation'>;

export const centreOf = (el: Geometry): Point => ({ x: el.x + el.width / 2, y: el.y + el.height / 2 });

/** Half-extents of the axis-aligned bounding box of a w x h box rotated by `deg`. */
export function rotatedHalfExtents(width: number, height: number, deg: number): { hw: number; hh: number } {
  const t = degToRad(deg);
  const c = Math.abs(Math.cos(t));
  const s = Math.abs(Math.sin(t));
  return { hw: (width * c + height * s) / 2, hh: (width * s + height * c) / 2 };
}

/** Axis-aligned bounding box of the rotated element (mm). */
export function rotatedAabb(el: Geometry): Rect {
  const { x: cx, y: cy } = centreOf(el);
  const { hw, hh } = rotatedHalfExtents(el.width, el.height, el.rotation || 0);
  return { x: cx - hw, y: cy - hh, width: hw * 2, height: hh * 2 };
}

export function rectContains(outer: Rect, inner: Rect, eps = EPS_MM): boolean {
  return (
    inner.x >= outer.x - eps &&
    inner.y >= outer.y - eps &&
    inner.x + inner.width <= outer.x + outer.width + eps &&
    inner.y + inner.height <= outer.y + outer.height + eps
  );
}

/** Rotate point p about centre c by `deg` (clockwise in screen space, y down). */
export function rotatePoint(p: Point, c: Point, deg: number): Point {
  const t = degToRad(deg);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * Math.cos(t) - dy * Math.sin(t), y: c.y + dx * Math.sin(t) + dy * Math.cos(t) };
}

/** The four corners of the rotated element (useful for guides / tests). */
export function rotatedCorners(el: Geometry): Point[] {
  const c = centreOf(el);
  return [
    { x: el.x, y: el.y },
    { x: el.x + el.width, y: el.y },
    { x: el.x + el.width, y: el.y + el.height },
    { x: el.x, y: el.y + el.height },
  ].map((p) => rotatePoint(p, c, el.rotation || 0));
}

/** Top-left of the unrotated box from its centre. */
export const topLeftFromCentre = (cx: number, cy: number, width: number, height: number): Point => ({ x: cx - width / 2, y: cy - height / 2 });

/**
 * Clamp a centre point so a box with the given half-extents stays inside `box`.
 * If the box is larger than the container on an axis, it is centred on that axis.
 */
export function clampCentre(c: Point, hw: number, hh: number, box: Rect): Point {
  const minX = box.x + hw;
  const maxX = box.x + box.width - hw;
  const minY = box.y + hh;
  const maxY = box.y + box.height - hh;
  return {
    x: minX > maxX ? box.x + box.width / 2 : clamp(c.x, minX, maxX),
    y: minY > maxY ? box.y + box.height / 2 : clamp(c.y, minY, maxY),
  };
}

/**
 * Make a geometry legal inside `box`: shrink uniformly if its rotated AABB is larger than the box,
 * then translate it inside. Returns the factor applied (1 = no shrink) so callers can scale fonts.
 */
export function fitGeometryInto<T extends Geometry>(el: T, box: Rect): { el: T; scale: number } {
  let { width, height } = el;
  const ext = rotatedHalfExtents(width, height, el.rotation || 0);
  let scale = 1;
  if (ext.hw * 2 > box.width + EPS_MM || ext.hh * 2 > box.height + EPS_MM) {
    scale = Math.min(box.width / (ext.hw * 2), box.height / (ext.hh * 2));
    width *= scale;
    height *= scale;
  }
  const { hw, hh } = rotatedHalfExtents(width, height, el.rotation || 0);
  const c = clampCentre(centreOf(el), hw, hh, box);
  const tl = topLeftFromCentre(c.x, c.y, width, height);
  return { el: { ...el, x: round2(tl.x), y: round2(tl.y), width: round2(width), height: round2(height) }, scale };
}

/* ------------------------------------------------------------------ */
/* Screen <-> mm view transform                                        */
/* ------------------------------------------------------------------ */

/** Stage-space position of the trim origin and pixels per mm. */
export interface ViewTransform {
  x: number;
  y: number;
  scale: number;
}
export const toMm = (p: Point, v: ViewTransform): Point => ({ x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale });
export const toStage = (p: Point, v: ViewTransform): Point => ({ x: v.x + p.x * v.scale, y: v.y + p.y * v.scale });

/**
 * Konva Transformer boxes: (x, y) is the rotated top-left corner in stage px, rotation in RADIANS.
 * Returns centre / size / rotation in mm and degrees.
 */
export function transformerBoxToMm(box: { x: number; y: number; width: number; height: number; rotation: number }, v: ViewTransform) {
  const cos = Math.cos(box.rotation);
  const sin = Math.sin(box.rotation);
  const cxPx = box.x + (box.width / 2) * cos - (box.height / 2) * sin;
  const cyPx = box.y + (box.width / 2) * sin + (box.height / 2) * cos;
  const c = toMm({ x: cxPx, y: cyPx }, v);
  return { cx: c.x, cy: c.y, width: box.width / v.scale, height: box.height / v.scale, rotation: radToDeg(box.rotation) };
}

/** Fit-to-container scale (px per mm) for a box of the given mm size. */
export function fitScale(containerW: number, containerH: number, contentWmm: number, contentHmm: number, paddingPx = 40): number {
  const w = Math.max(40, containerW - paddingPx * 2);
  const h = Math.max(40, containerH - paddingPx * 2);
  return Math.max(0.05, Math.min(w / contentWmm, h / contentHmm));
}

/** "Nice" ruler step (mm) so major ticks are at least `minPx` apart. */
export function rulerStep(scale: number, minPx = 48): { major: number; minor: number } {
  // major step -> subdivisions
  const table: [number, number][] = [
    [1, 5], [2, 4], [5, 5], [10, 10], [20, 4], [25, 5], [50, 5], [100, 10], [200, 4], [250, 5], [500, 5], [1000, 10],
  ];
  const [major, div] = table.find(([m]) => m * scale >= minPx) ?? table[table.length - 1];
  let minor = major / div;
  // keep minor ticks readable: never closer than 4px
  if (minor * scale < 4) minor = major / 2;
  return { major, minor };
}

/* ------------------------------------------------------------------ */
/* Scaling a set of elements to a new document size                     */
/* ------------------------------------------------------------------ */

/**
 * Scales elements authored for `from` (mm) uniformly into `to`, keeping them centred, and then
 * enforces print-area rules. Font sizes / letter spacing / strokes scale with the same factor
 * (fonts clamped to product limits). Used for templates and for size changes in the designer.
 */
export function scaleElementsToSize(elements: DesignElement[], from: { widthMm: number; heightMm: number }, ctx: PrintContext): DesignElement[] {
  const k = Math.min(ctx.widthMm / from.widthMm, ctx.heightMm / from.heightMm);
  const sameSize = Math.abs(from.widthMm - ctx.widthMm) < EPS_MM && Math.abs(from.heightMm - ctx.heightMm) < EPS_MM;
  return elements.map((el) => {
    let next: DesignElement = { ...el };
    if (!sameSize) {
      const c = centreOf(el);
      const ncx = (c.x - from.widthMm / 2) * k + ctx.widthMm / 2;
      const ncy = (c.y - from.heightMm / 2) * k + ctx.heightMm / 2;
      const w = el.width * k;
      const h = el.height * k;
      const tl = topLeftFromCentre(ncx, ncy, w, h);
      next = { ...next, x: tl.x, y: tl.y, width: w, height: h };
      if (el.fontSize) next.fontSize = el.fontSize * k;
      if (el.letterSpacing) next.letterSpacing = el.letterSpacing * k;
      if (el.strokeWidth) next.strokeWidth = el.strokeWidth * k;
      if (el.cornerRadius) next.cornerRadius = el.cornerRadius * k;
    }
    return constrainElement(next, ctx);
  });
}

/** Clamp typography to product limits and keep geometry inside the element's allowed box. */
export function constrainElement(el: DesignElement, ctx: PrintContext): DesignElement {
  const { el: fitted, scale } = fitGeometryInto(el, allowedBoxFor(el.type, ctx));
  const out: DesignElement = { ...fitted, rotation: normalizeRotation(el.rotation || 0) };
  if (out.type === 'text') {
    const lo = ctx.minFontSizePt;
    const hi = ctx.maxFontSizePt;
    const r1 = (v: number) => Math.round(v * 10) / 10;
    out.fontSize = r1(clamp((el.fontSize ?? 12) * scale, lo, hi));
    if (out.minFontSize != null) out.minFontSize = r1(clamp(out.minFontSize, lo, hi));
    if (out.maxFontSize != null) out.maxFontSize = r1(clamp(out.maxFontSize, out.minFontSize ?? lo, hi));
    if (scale !== 1 && out.letterSpacing) out.letterSpacing = round2(out.letterSpacing * scale);
  }
  return out;
}
