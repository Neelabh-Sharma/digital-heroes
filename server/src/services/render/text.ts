/**
 * Text layout with real font metrics (opentype.js). Shared by the renderer (glyph outlines),
 * design validation (overflow warnings) and the CSV engine (per-row TEXT_OVERFLOW checks).
 *
 * Rules (mirrors the designer, see models/DesignElement.ts):
 *  - explicit "\n" line breaks only, no automatic word wrap
 *  - letterSpacing (pt) is added between consecutive glyphs of a line
 *  - each line occupies lineHeight x fontSize; glyphs sit on the CSS-style half-leading baseline
 *  - fit "shrink": start at min(fontSize, maxFontSize) and reduce until every line fits the box
 *    width and the block fits the box height; below minFontSize the text overflows
 */
import type opentype from 'opentype.js';
import { faceFor, getFont, type LoadedFont } from './fonts';
import type { PathCmd } from './paths';
import { MM_PER_PT } from './units';

export const PLACEHOLDER_RE = /\{\{\s*([A-Za-z0-9_-]{1,40})\s*\}\}/g;
const EPS = 0.01; // mm tolerance for fit checks
const SIZE_STEP = 0.25; // pt decrement of shrink-to-fit (matches the client designer)
export const DEFAULT_MIN_FONT_PT = 4;

export interface TextElementLike {
  id: string;
  text?: string | null;
  fontFamily?: string | null;
  fontWeight?: number | null;
  fontSize?: number | null;
  width: number;
  height: number;
  align?: string | null;
  verticalAlign?: string | null;
  letterSpacing?: number | null;
  lineHeight?: number | null;
  fit?: string | null;
  minFontSize?: number | null;
  maxFontSize?: number | null;
  textTransform?: string | null;
}

/** Unique placeholder names used in a string, in order of first appearance. */
export function extractPlaceholders(text: string | null | undefined): string[] {
  const out: string[] = [];
  if (!text) return out;
  for (const m of text.matchAll(PLACEHOLDER_RE)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/**
 * Replace {{tokens}}. Without a variables map the tokens are kept literally (designer / proof of
 * the template); with a map, unknown tokens become empty strings.
 */
export function substitute(text: string, variables?: Record<string, string> | null): string {
  if (!variables) return text;
  return text.replace(PLACEHOLDER_RE, (_m, name: string) =>
    Object.prototype.hasOwnProperty.call(variables, name) ? String(variables[name] ?? '') : '',
  );
}

/** Final text to typeset: substituted, transformed, normalised line breaks, control chars removed. */
export function resolveText(el: TextElementLike, variables?: Record<string, string> | null): string {
  let t = substitute(el.text ?? '', variables).replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  // eslint-disable-next-line no-control-regex
  t = t.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '');
  if (el.textTransform === 'uppercase') t = t.toUpperCase();
  return t;
}

interface GlyphInfo {
  face: opentype.Font;
  glyph: opentype.Glyph;
}

const glyphCache = new WeakMap<LoadedFont['faces'], Map<string, GlyphInfo | null>>();

function lookup(font: LoadedFont, ch: string): GlyphInfo | null {
  let m = glyphCache.get(font.faces);
  if (!m) {
    m = new Map();
    glyphCache.set(font.faces, m);
  }
  if (m.has(ch)) return m.get(ch)!;
  const r = faceFor(font, ch);
  m.set(ch, r);
  return r;
}

/** Characters with no glyph in the element's font (ignores line breaks). */
export function missingGlyphs(font: LoadedFont, text: string): string[] {
  const out = new Set<string>();
  for (const ch of text) {
    if (ch === '\n') continue;
    if (!lookup(font, ch)) out.add(ch);
  }
  return [...out];
}

/**
 * Line width is linear in font size: width(S) = S * perPtMm + spacingMm.
 * Precomputing these two numbers lets shrink-to-fit be solved exactly instead of by trial.
 */
interface LineMetrics {
  text: string;
  perPtMm: number; // advance (incl. kerning) in mm per 1pt of font size
  spacingMm: number; // total letter spacing in mm (independent of font size)
}

function lineMetrics(font: LoadedFont, line: string, letterSpacingPt: number): LineMetrics {
  let units = 0; // in em fractions
  let count = 0;
  let prev: GlyphInfo | null = null;
  for (const ch of line) {
    const g = lookup(font, ch);
    if (!g) continue;
    if (prev && prev.face === g.face) units += prev.face.getKerningValue(prev.glyph, g.glyph) / g.face.unitsPerEm;
    units += (g.glyph.advanceWidth ?? 0) / g.face.unitsPerEm;
    count++;
    prev = g;
  }
  return { text: line, perPtMm: units * MM_PER_PT, spacingMm: Math.max(0, count - 1) * letterSpacingPt * MM_PER_PT };
}

export interface TextLayoutFit {
  elementId: string;
  requestedSize: number;
  finalSize: number;
  overflow: boolean;
  lines: string[];
  /** widest line at the final size (mm) */
  widthMm: number;
  /** block height at the final size (mm) */
  heightMm: number;
  missingChars: string[];
  fontFamily: string;
  fontWeight: number;
  fontSubstituted: boolean;
}

export interface FitLimits {
  /** product-level font size floor (pt); used when the element has no minFontSize */
  minFontSizePt?: number;
  maxFontSizePt?: number;
}

/** Measure / shrink-fit a text element. Pure function of the element, variables and font files. */
export function fitText(el: TextElementLike, variables?: Record<string, string> | null, limits: FitLimits = {}): TextLayoutFit {
  const font = getFont(el.fontFamily, el.fontWeight);
  const text = resolveText(el, variables);
  const lines = text.split('\n');
  const ls = el.letterSpacing ?? 0;
  const lh = el.lineHeight ?? 1.2;
  const metrics = lines.map((l) => lineMetrics(font, l, ls));
  const base = el.fontSize ?? 12;
  const shrink = el.fit === 'shrink';
  const requested = shrink ? Math.min(base, el.maxFontSize ?? base, limits.maxFontSizePt ?? Infinity) : base;
  const minSize = Math.max(el.minFontSize ?? limits.minFontSizePt ?? DEFAULT_MIN_FONT_PT, 0.5);

  const widthAt = (s: number) => Math.max(0, ...metrics.map((m) => s * m.perPtMm + m.spacingMm));
  const heightAt = (s: number) => lines.length * lh * s * MM_PER_PT;
  const fitsAt = (s: number) => widthAt(s) <= el.width + EPS && heightAt(s) <= el.height + EPS;

  let finalSize = requested;
  let overflow = false;
  if (shrink) {
    // Largest size satisfying every linear constraint.
    let max = requested;
    for (const m of metrics) {
      if (m.perPtMm > 0) max = Math.min(max, (el.width + EPS - m.spacingMm) / m.perPtMm);
      else if (m.spacingMm > el.width + EPS) max = -1;
    }
    if (lines.length) max = Math.min(max, (el.height + EPS) / (lines.length * lh * MM_PER_PT));
    // Step down from the requested size in SIZE_STEP decrements (same sequence as the designer).
    const steps = max >= requested ? 0 : Math.ceil((requested - max) / SIZE_STEP - 1e-9);
    finalSize = Number((requested - steps * SIZE_STEP).toFixed(4));
    if (!(finalSize >= minSize) || !fitsAt(finalSize)) {
      finalSize = Math.min(requested, minSize);
      overflow = !fitsAt(finalSize);
    }
  } else {
    overflow = !fitsAt(finalSize);
  }

  return {
    elementId: el.id,
    requestedSize: requested,
    finalSize,
    overflow,
    lines,
    widthMm: widthAt(finalSize),
    heightMm: heightAt(finalSize),
    missingChars: missingGlyphs(font, text),
    fontFamily: font.family,
    fontWeight: font.weight,
    fontSubstituted: font.substituted,
  };
}

/**
 * Glyph outlines for a text element in its LOCAL box space (mm, y-down, origin = box top-left).
 * Text is never clipped to its box here; overflow is reported through `fit`.
 */
export function layoutTextPaths(el: TextElementLike, variables?: Record<string, string> | null, limits: FitLimits = {}) {
  const fit = fitText(el, variables, limits);
  const font = getFont(el.fontFamily, el.fontWeight);
  const sizeMm = fit.finalSize * MM_PER_PT;
  const lsMm = (el.letterSpacing ?? 0) * MM_PER_PT;
  const lineBox = (el.lineHeight ?? 1.2) * sizeMm;
  const asc = (font.ascender / font.unitsPerEm) * sizeMm;
  const desc = (font.descender / font.unitsPerEm) * sizeMm; // negative
  const halfLeading = (lineBox - (asc - desc)) / 2;
  const blockH = fit.lines.length * lineBox;
  const top = el.verticalAlign === 'middle' ? (el.height - blockH) / 2 : el.verticalAlign === 'bottom' ? el.height - blockH : 0;

  const cmds: PathCmd[] = [];
  fit.lines.forEach((line, i) => {
    const m = lineMetrics(font, line, el.letterSpacing ?? 0);
    const lineW = m.perPtMm * fit.finalSize + m.spacingMm;
    let x = el.align === 'center' ? (el.width - lineW) / 2 : el.align === 'right' ? el.width - lineW : 0;
    const baseline = top + i * lineBox + halfLeading + asc;
    let prev: GlyphInfo | null = null;
    for (const ch of line) {
      const g = lookup(font, ch);
      if (!g) continue;
      const scale = sizeMm / g.face.unitsPerEm;
      if (prev) {
        if (prev.face === g.face) x += prev.face.getKerningValue(prev.glyph, g.glyph) * scale;
        x += lsMm;
      }
      const p = g.glyph.getPath(x, baseline, sizeMm);
      for (const c of p.commands as unknown as PathCmd[]) cmds.push({ ...c });
      x += (g.glyph.advanceWidth ?? 0) * scale;
      prev = g;
    }
  });
  return { cmds, fit };
}
