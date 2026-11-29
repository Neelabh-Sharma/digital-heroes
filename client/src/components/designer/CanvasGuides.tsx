/**
 * Print guides drawn above the artwork (non-interactive, mm space; line widths in screen px):
 *  - veil over the bleed zone outside the cut shape (what gets trimmed off)
 *  - bleed edge (red dashed), trim / cut line (solid ink, honours rounded / circle shapes),
 *    safe margin (green dashed), each with a small mono label
 *  - copper snap lines (trim / centre / safe / other elements) while dragging
 */
import { Group, Line, Rect, Shape, Text } from 'react-konva';
import type Konva from 'konva';
import { bleedBox, safeBox, type PrintContext } from '@/utils/designMath';
import type { SnapLines } from '@/utils/designSnap';

const BLEED = '#D64545';
const TRIM = '#141A26';
const SAFE = '#1F7A55';
const SNAP = '#C8642D';

/** Guide colours, shared with the on-canvas legend. */
export const GUIDE_COLOURS = { bleed: BLEED, trim: TRIM, safe: SAFE, snap: SNAP } as const;

/** Path of the cut shape in mm (rect / rounded / circle-or-ellipse). */
function cutPath(c: CanvasRenderingContext2D, ctx: PrintContext, inset = 0, reverse = false) {
  const x = inset;
  const y = inset;
  const w = Math.max(0, ctx.widthMm - inset * 2);
  const h = Math.max(0, ctx.heightMm - inset * 2);
  if (ctx.shape === 'circle') {
    c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2, reverse);
    return;
  }
  const r = ctx.shape === 'rounded' ? Math.max(0, Math.min(ctx.cornerRadiusMm - inset, w / 2, h / 2)) : 0;
  if (!reverse) {
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r);
    c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h);
    c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r);
    c.arcTo(x, y, x + r, y, r);
  } else {
    c.moveTo(x + r, y);
    c.arcTo(x, y, x, y + r, r);
    c.lineTo(x, y + h - r);
    c.arcTo(x, y + h, x + r, y + h, r);
    c.lineTo(x + w - r, y + h);
    c.arcTo(x + w, y + h, x + w, y + h - r, r);
    c.lineTo(x + w, y + r);
    c.arcTo(x + w, y, x + w - r, y, r);
  }
  c.closePath();
}

const isCentre = (v: number, size: number) => Math.abs(v - size / 2) < 1e-4;

export function CanvasGuides({ ctx, scale, snap, show }: { ctx: PrintContext; scale: number; snap: SnapLines; show: boolean }) {
  const b = bleedBox(ctx);
  const s = safeBox(ctx);
  const px = (n: number) => n / scale; // screen px -> mm
  const label = { fontFamily: 'JetBrains Mono', fontSize: px(9.5), listening: false, wrap: 'none' as const };

  const strokeShape = (inset: number, colour: string, dash?: number[], width = 1) => (konvaCtx: Konva.Context, shape: Konva.Shape) => {
    const c = konvaCtx._context;
    c.save();
    c.beginPath();
    cutPath(c, ctx, inset);
    c.restore();
    // stroke with an identity-scaled pen so lines stay crisp regardless of zoom
    const m = c.getTransform();
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    const ratio = Math.hypot(m.a, m.b) / scale; // canvas pixel ratio
    c.lineWidth = width * ratio;
    c.strokeStyle = colour;
    c.setLineDash(dash ? dash.map((d) => d * ratio) : []);
    c.stroke();
    c.restore();
    void shape;
  };

  return (
    <Group listening={false}>
      {/* bleed zone veil: bleed rect minus the cut shape (even-odd) */}
      <Shape
        sceneFunc={(konvaCtx) => {
          const c = konvaCtx._context;
          c.beginPath();
          c.rect(b.x, b.y, b.width, b.height);
          cutPath(c, ctx, 0, true);
          c.fillStyle = 'rgba(251, 249, 245, 0.55)';
          c.fill('evenodd');
        }}
      />
      {show && (
        <>
          <Rect x={b.x} y={b.y} width={b.width} height={b.height} stroke={BLEED} strokeWidth={1} strokeScaleEnabled={false} dash={[6, 4]} opacity={0.85} />
          <Shape sceneFunc={strokeShape(0, TRIM, undefined, 1.25)} />
          {ctx.safeMm > 0 && s.width > 0 && s.height > 0 && <Shape sceneFunc={strokeShape(ctx.safeMm, SAFE, [4, 3], 1)} />}

          <Text {...label} x={b.x} y={b.y - px(14)} text={`BLEED +${ctx.bleedMm}`} fill={BLEED} />
          <Text {...label} x={b.x} y={b.y + b.height + px(5)} text={`TRIM ${ctx.widthMm} × ${ctx.heightMm} MM`} fill={TRIM} />
          {ctx.safeMm > 0 && <Text {...label} x={s.x + px(4)} y={s.y + px(3)} text={`SAFE ${ctx.safeMm}`} fill={SAFE} opacity={0.9} />}
        </>
      )}
      {snap.x.map((x) => (
        <Line key={`sx${x}`} points={[x, b.y - px(8), x, b.y + b.height + px(8)]} stroke={SNAP} strokeWidth={1} strokeScaleEnabled={false} dash={isCentre(x, ctx.widthMm) ? undefined : [3, 3]} />
      ))}
      {snap.y.map((y) => (
        <Line key={`sy${y}`} points={[b.x - px(8), y, b.x + b.width + px(8), y]} stroke={SNAP} strokeWidth={1} strokeScaleEnabled={false} dash={isCentre(y, ctx.heightMm) ? undefined : [3, 3]} />
      ))}
    </Group>
  );
}

/** Ruler strips (top + left) in screen space, 0 at the trim edge, with the selection extent highlighted. */
export const RULER_PX = 22;

export function drawRulers(
  c: CanvasRenderingContext2D,
  o: { width: number; height: number; view: { x: number; y: number; scale: number }; major: number; minor: number; highlight?: { x: number; y: number; width: number; height: number } | null; trimW: number; trimH: number },
) {
  const { width, height, view, major, minor } = o;
  const R = RULER_PX;
  c.save();
  c.fillStyle = '#FBF9F5';
  c.fillRect(0, 0, width, R);
  c.fillRect(0, 0, R, height);
  // trim extent band
  c.fillStyle = 'rgba(20, 26, 38, 0.05)';
  c.fillRect(Math.max(R, view.x), 0, o.trimW * view.scale, R);
  c.fillRect(0, Math.max(R, view.y), R, o.trimH * view.scale);
  if (o.highlight) {
    c.fillStyle = 'rgba(200, 100, 45, 0.22)';
    c.fillRect(view.x + o.highlight.x * view.scale, 0, o.highlight.width * view.scale, R);
    c.fillRect(0, view.y + o.highlight.y * view.scale, R, o.highlight.height * view.scale);
  }
  c.strokeStyle = '#9AA0AE';
  c.fillStyle = '#6B7385';
  c.lineWidth = 1;
  c.font = '9px "JetBrains Mono", monospace';
  c.textBaseline = 'top';

  const isMajor = (v: number) => Math.abs(v / major - Math.round(v / major)) < 1e-6;
  // top ruler
  c.beginPath();
  const startX = Math.floor((R - view.x) / view.scale / minor) * minor;
  const endX = (width - view.x) / view.scale;
  for (let v = startX; v <= endX; v += minor) {
    const x = Math.round(view.x + v * view.scale) + 0.5;
    if (x < R) continue;
    const len = isMajor(v) ? 9 : 4;
    c.moveTo(x, R);
    c.lineTo(x, R - len);
    if (isMajor(v)) c.fillText(String(Math.round(v)), x + 2, 3);
  }
  // left ruler
  const startY = Math.floor((R - view.y) / view.scale / minor) * minor;
  const endY = (height - view.y) / view.scale;
  for (let v = startY; v <= endY; v += minor) {
    const y = Math.round(view.y + v * view.scale) + 0.5;
    if (y < R) continue;
    const len = isMajor(v) ? 9 : 4;
    c.moveTo(R, y);
    c.lineTo(R - len, y);
    if (isMajor(v)) {
      c.save();
      c.translate(3, y + 2);
      c.rotate(Math.PI / 2);
      c.fillText(String(Math.round(v)), 0, -9);
      c.restore();
    }
  }
  c.stroke();
  // borders + corner
  c.strokeStyle = '#E2D9CA';
  c.beginPath();
  c.moveTo(0, R + 0.5);
  c.lineTo(width, R + 0.5);
  c.moveTo(R + 0.5, 0);
  c.lineTo(R + 0.5, height);
  c.stroke();
  c.fillStyle = '#F6F2EA';
  c.fillRect(0, 0, R, R);
  c.fillStyle = '#C8642D';
  c.font = '600 8px "JetBrains Mono", monospace';
  c.fillText('MM', 4, 7);
  c.restore();
}
