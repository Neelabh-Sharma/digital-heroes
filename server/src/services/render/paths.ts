/**
 * Resolution-independent vector paths shared by the SVG and PDF back-ends.
 * Coordinates are millimetres in a y-down space (same as the design model).
 */
import { round } from './units';

export type PathCmd =
  | { type: 'M'; x: number; y: number }
  | { type: 'L'; x: number; y: number }
  | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { type: 'Q'; x1: number; y1: number; x: number; y: number }
  | { type: 'Z' };

/** 2D affine matrix [a b c d e f] mapping (x,y) -> (a x + c y + e, b x + d y + f) (SVG/PDF order). */
export type Matrix = [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function multiply(m1: Matrix, m2: Matrix): Matrix {
  // returns m1 x m2 (apply m2 first, then m1)
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1];
}

export const translateM = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
export const scaleM = (sx: number, sy: number): Matrix => [sx, 0, 0, sy, 0, 0];
export function rotateM(deg: number): Matrix {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, s, -s, c, 0, 0];
}

export function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/**
 * Transform from an element's local box space (origin = unrotated box top-left) to design space:
 * rotation (degrees, clockwise on screen because y points down) is about the box centre.
 */
export function elementMatrix(el: { x: number; y: number; width: number; height: number; rotation?: number | null }): Matrix {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  return multiply(translateM(cx, cy), multiply(rotateM(el.rotation ?? 0), translateM(-el.width / 2, -el.height / 2)));
}

/** Axis-aligned bounds of an element's rotated box, in design mm. */
export function rotatedBounds(el: { x: number; y: number; width: number; height: number; rotation?: number | null }) {
  const m = elementMatrix(el);
  const pts = [
    applyMatrix(m, 0, 0),
    applyMatrix(m, el.width, 0),
    applyMatrix(m, el.width, el.height),
    applyMatrix(m, 0, el.height),
  ];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

const K = 0.5522847498307936; // cubic Bezier circle constant

export function rectPath(x: number, y: number, w: number, h: number, r = 0): PathCmd[] {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr <= 0) {
    return [{ type: 'M', x, y }, { type: 'L', x: x + w, y }, { type: 'L', x: x + w, y: y + h }, { type: 'L', x, y: y + h }, { type: 'Z' }];
  }
  const k = rr * K;
  return [
    { type: 'M', x: x + rr, y },
    { type: 'L', x: x + w - rr, y },
    { type: 'C', x1: x + w - rr + k, y1: y, x2: x + w, y2: y + rr - k, x: x + w, y: y + rr },
    { type: 'L', x: x + w, y: y + h - rr },
    { type: 'C', x1: x + w, y1: y + h - rr + k, x2: x + w - rr + k, y2: y + h, x: x + w - rr, y: y + h },
    { type: 'L', x: x + rr, y: y + h },
    { type: 'C', x1: x + rr - k, y1: y + h, x2: x, y2: y + h - rr + k, x, y: y + h - rr },
    { type: 'L', x, y: y + rr },
    { type: 'C', x1: x, y1: y + rr - k, x2: x + rr - k, y2: y, x: x + rr, y },
    { type: 'Z' },
  ];
}

export function ellipsePath(x: number, y: number, w: number, h: number): PathCmd[] {
  const rx = w / 2;
  const ry = h / 2;
  const cx = x + rx;
  const cy = y + ry;
  const kx = rx * K;
  const ky = ry * K;
  return [
    { type: 'M', x: cx + rx, y: cy },
    { type: 'C', x1: cx + rx, y1: cy + ky, x2: cx + kx, y2: cy + ry, x: cx, y: cy + ry },
    { type: 'C', x1: cx - kx, y1: cy + ry, x2: cx - rx, y2: cy + ky, x: cx - rx, y: cy },
    { type: 'C', x1: cx - rx, y1: cy - ky, x2: cx - kx, y2: cy - ry, x: cx, y: cy - ry },
    { type: 'C', x1: cx + kx, y1: cy - ry, x2: cx + rx, y2: cy - ky, x: cx + rx, y: cy },
    { type: 'Z' },
  ];
}

export function toSvgD(cmds: PathCmd[], d = 3): string {
  const n = (v: number) => String(round(v, d));
  return cmds
    .map((c) => {
      switch (c.type) {
        case 'M':
        case 'L':
          return `${c.type}${n(c.x)} ${n(c.y)}`;
        case 'C':
          return `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
        case 'Q':
          return `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`;
        case 'Z':
          return 'Z';
      }
    })
    .join('');
}

/** Convert quadratic segments to cubics (PDF has no quadratic operator). */
export function toCubic(cmds: PathCmd[]): PathCmd[] {
  const out: PathCmd[] = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  for (const c of cmds) {
    if (c.type === 'Q') {
      out.push({
        type: 'C',
        x1: cx + (2 / 3) * (c.x1 - cx),
        y1: cy + (2 / 3) * (c.y1 - cy),
        x2: c.x + (2 / 3) * (c.x1 - c.x),
        y2: c.y + (2 / 3) * (c.y1 - c.y),
        x: c.x,
        y: c.y,
      });
      cx = c.x;
      cy = c.y;
      continue;
    }
    out.push(c);
    if (c.type === 'M') {
      cx = sx = c.x;
      cy = sy = c.y;
    } else if (c.type === 'Z') {
      cx = sx;
      cy = sy;
    } else {
      cx = c.x;
      cy = c.y;
    }
  }
  return out;
}
