/**
 * Drag snapping for the designer (UI only - never changes the saved model, it just nudges the
 * dragged centre so an edge / centre lines up with a guide).
 *
 * Targets (mm): trim edges + centre lines, safe margin, and the rotated bounding boxes
 * (edges + centre) of the other elements. The dragged element's rotated AABB left/centre/right
 * (and top/middle/bottom) are compared against the targets; the closest one within `tol` wins.
 */
import type { DesignElement } from '@/types/api';
import { rotatedAabb, type Point, type PrintContext } from './designMath';

export interface SnapLines {
  /** vertical guide lines (x positions in mm) */
  x: number[];
  /** horizontal guide lines (y positions in mm) */
  y: number[];
}

export const NO_SNAP: SnapLines = { x: [], y: [] };

export interface SnapTargets {
  x: number[];
  y: number[];
}

export function snapTargets(ctx: PrintContext, others: DesignElement[]): SnapTargets {
  const x = [0, ctx.widthMm / 2, ctx.widthMm];
  const y = [0, ctx.heightMm / 2, ctx.heightMm];
  if (ctx.safeMm > 0) {
    x.push(ctx.safeMm, ctx.widthMm - ctx.safeMm);
    y.push(ctx.safeMm, ctx.heightMm - ctx.safeMm);
  }
  for (const o of others) {
    const b = rotatedAabb(o);
    x.push(b.x, b.x + b.width / 2, b.x + b.width);
    y.push(b.y, b.y + b.height / 2, b.y + b.height);
  }
  return { x, y };
}

function bestOffset(cands: number[], targets: number[], tol: number): { delta: number; line: number } | null {
  let best: { delta: number; line: number } | null = null;
  for (const c of cands)
    for (const t of targets) {
      const d = t - c;
      if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.delta))) best = { delta: d, line: t };
    }
  return best;
}

/** Snap a centre point so the closest edge / centre within `tol` lands exactly on a target. */
export function snapCentre(c: Point, hw: number, hh: number, targets: SnapTargets, tol: number): Point {
  const sx = bestOffset([c.x - hw, c.x, c.x + hw], targets.x, tol);
  const sy = bestOffset([c.y - hh, c.y, c.y + hh], targets.y, tol);
  return { x: c.x + (sx?.delta ?? 0), y: c.y + (sy?.delta ?? 0) };
}

/** Every target line the box (centre +- half extents) currently sits on. */
export function touchingLines(c: Point, hw: number, hh: number, targets: SnapTargets): SnapLines {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;
  const xs = [c.x - hw, c.x, c.x + hw];
  const ys = [c.y - hh, c.y, c.y + hh];
  return {
    x: Array.from(new Set(targets.x.filter((t) => xs.some((v) => near(v, t))))).sort((a, b) => a - b),
    y: Array.from(new Set(targets.y.filter((t) => ys.some((v) => near(v, t))))).sort((a, b) => a - b),
  };
}

export const sameSnap = (a: SnapLines, b: SnapLines) => a.x.length === b.x.length && a.y.length === b.y.length && a.x.every((v, i) => v === b.x[i]) && a.y.every((v, i) => v === b.y[i]);

/** Alt / Option held = temporarily disable snapping (tracked globally, cheap). */
let altDown = false;
if (typeof window !== 'undefined') {
  const set = (e: KeyboardEvent | PointerEvent) => (altDown = e.altKey);
  window.addEventListener('keydown', set, { capture: true });
  window.addEventListener('keyup', set, { capture: true });
  window.addEventListener('pointermove', set, { capture: true, passive: true });
  window.addEventListener('blur', () => (altDown = false));
}
export const snappingSuspended = () => altDown;
