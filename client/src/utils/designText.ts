/**
 * Text helpers: designer fonts, placeholder tokens, canvas text measurement and the
 * shrink-to-fit rule from the build contract:
 *
 *   explicit "\n" line breaks only (no auto word-wrap);
 *   fit 'shrink' reduces size from min(fontSize, maxFontSize) down to minFontSize until every line
 *   fits the box width and all lines fit the box height; below minFontSize -> overflow.
 *
 * Line box model (same as Konva.Text): each line is fontSize * lineHeight tall, the block is
 * lines * fontSize * lineHeight tall, letterSpacing is added between characters (n - 1 gaps).
 */
import type { DesignElement } from '@/types/api';
import { EPS_MM, ptToMm, type PrintContext } from './designMath';

export interface DesignerFont {
  family: string;
  weights: (400 | 700)[];
  /** short descriptor shown in the picker */
  note: string;
}

/** The seven families the server can render (WOFF files from @fontsource). */
export const DESIGNER_FONTS: DesignerFont[] = [
  { family: 'Inter', weights: [400, 700], note: 'Neutral sans' },
  { family: 'Space Grotesk', weights: [400, 700], note: 'Technical sans' },
  { family: 'Oswald', weights: [400, 700], note: 'Condensed, numbers' },
  { family: 'Roboto Slab', weights: [400, 700], note: 'Slab serif' },
  { family: 'Bebas Neue', weights: [400], note: 'Display caps' },
  { family: 'Playfair Display', weights: [400, 700], note: 'Elegant serif' },
  { family: 'JetBrains Mono', weights: [400, 700], note: 'Monospace' },
];

export function allowedFontsFor(ctx: Pick<PrintContext, 'allowedFonts'>): DesignerFont[] {
  if (!ctx.allowedFonts?.length) return DESIGNER_FONTS;
  const allowed = new Set(ctx.allowedFonts.map((f) => f.toLowerCase()));
  const list = DESIGNER_FONTS.filter((f) => allowed.has(f.family.toLowerCase()));
  return list.length ? list : DESIGNER_FONTS;
}

export function fontSupportsWeight(family: string | undefined, weight: number): boolean {
  const f = DESIGNER_FONTS.find((x) => x.family === family);
  return f ? f.weights.includes(weight as 400 | 700) : weight === 400;
}

/* ---------------- placeholders ---------------- */

const TOKEN_RE = /\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g;

/** Unique placeholder names used in a string, in order of appearance. */
export function extractPlaceholders(text: string | undefined): string[] {
  if (!text) return [];
  const out: string[] = [];
  for (const m of text.matchAll(TOKEN_RE)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

export function designPlaceholders(elements: DesignElement[]): string[] {
  const out: string[] = [];
  for (const el of elements) if (el.type === 'text') for (const p of extractPlaceholders(el.text)) if (!out.includes(p)) out.push(p);
  return out;
}

/** Normalise a user-typed token name into a safe placeholder key. */
export const toTokenName = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

/** Text as it will be drawn: placeholders substituted (when preview values exist) and case transform. */
export function displayText(el: Pick<DesignElement, 'text' | 'textTransform'>, vars?: Record<string, string> | null): string {
  let t = el.text ?? '';
  if (vars) t = t.replace(TOKEN_RE, (whole, key: string) => (key in vars ? vars[key] : whole));
  return el.textTransform === 'uppercase' ? t.toUpperCase() : t;
}

/* ---------------- measurement ---------------- */

let measureCtx: CanvasRenderingContext2D | null = null;
const widthCache = new Map<string, number>();
const REF_PX = 100; // measure at 100px and scale linearly - avoids hinting artefacts at tiny sizes

/** Call after web fonts finish loading so cached fallback-font widths are discarded. */
export function clearMeasureCache() {
  widthCache.clear();
}

/** Width of `line` at 1mm font size (excluding letter spacing). */
function unitWidth(line: string, family: string, weight: number): number {
  const key = `${weight}|${family}|${line}`;
  const hit = widthCache.get(key);
  if (hit != null) return hit;
  if (!measureCtx) {
    if (typeof document === 'undefined') return line.length * 0.55;
    measureCtx = document.createElement('canvas').getContext('2d');
  }
  if (!measureCtx) return line.length * 0.55;
  measureCtx.font = `${weight} ${REF_PX}px "${family}"`;
  const w = measureCtx.measureText(line).width / REF_PX;
  if (widthCache.size > 5000) widthCache.clear();
  widthCache.set(key, w);
  return w;
}

export interface TextStyle {
  fontFamily: string;
  fontWeight: number;
  fontSizePt: number;
  letterSpacingPt: number;
  lineHeight: number;
}

export function measureLineMm(line: string, s: TextStyle): number {
  const sizeMm = ptToMm(s.fontSizePt);
  const chars = Array.from(line).length;
  return unitWidth(line, s.fontFamily, s.fontWeight) * sizeMm + (chars > 1 ? ptToMm(s.letterSpacingPt) * (chars - 1) : 0);
}

export function measureBlockMm(text: string, s: TextStyle): { width: number; height: number; lines: string[] } {
  const lines = text.split('\n');
  const width = lines.reduce((m, l) => Math.max(m, measureLineMm(l, s)), 0);
  const height = lines.length * ptToMm(s.fontSizePt) * s.lineHeight;
  return { width, height, lines };
}

export interface FitResult {
  /** size the text is actually drawn at (pt) */
  sizePt: number;
  /** true when the text does not fit its box even at the smallest permitted size */
  overflow: boolean;
  /** natural block size at sizePt (mm) */
  width: number;
  height: number;
}

const SHRINK_STEP_PT = 0.25;

/** Resolve the drawn font size of a text element per the contract's fit rules. */
export function resolveTextFit(el: DesignElement, ctx: Pick<PrintContext, 'minFontSizePt' | 'maxFontSizePt'>, vars?: Record<string, string> | null): FitResult {
  const text = displayText(el, vars);
  const base: Omit<TextStyle, 'fontSizePt'> = {
    fontFamily: el.fontFamily || 'Inter',
    fontWeight: el.fontWeight ?? 400,
    letterSpacingPt: el.letterSpacing ?? 0,
    lineHeight: el.lineHeight ?? 1.2,
  };
  const hardMin = ctx.minFontSizePt;
  const hardMax = ctx.maxFontSizePt;
  const requested = Math.min(Math.max(el.fontSize ?? 12, hardMin), hardMax);
  const fits = (pt: number) => {
    const b = measureBlockMm(text, { ...base, fontSizePt: pt });
    return { ok: b.width <= el.width + EPS_MM && b.height <= el.height + EPS_MM, ...b };
  };

  if (el.fit !== 'shrink') {
    const r = fits(requested);
    return { sizePt: requested, overflow: !r.ok && text.trim().length > 0, width: r.width, height: r.height };
  }

  const start = Math.min(requested, el.maxFontSize != null ? Math.min(el.maxFontSize, hardMax) : hardMax);
  const floor = Math.max(hardMin, el.minFontSize ?? hardMin);
  let size = start;
  let r = fits(size);
  while (!r.ok && size - SHRINK_STEP_PT >= floor - 1e-9) {
    size = Math.round((size - SHRINK_STEP_PT) * 100) / 100;
    r = fits(size);
  }
  if (!r.ok && size > floor) {
    size = floor;
    r = fits(size);
  }
  return { sizePt: size, overflow: !r.ok && text.trim().length > 0, width: r.width, height: r.height };
}

/** Ensure the designer fonts are actually downloaded before measuring / drawing on canvas. */
export async function loadDesignerFonts(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const loads: Promise<unknown>[] = [];
  for (const f of DESIGNER_FONTS) for (const w of f.weights) loads.push(document.fonts.load(`${w} 32px "${f.family}"`).catch(() => undefined));
  await Promise.all(loads);
  clearMeasureCache();
}
