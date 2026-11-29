/** Colour parsing. Only hex colours (and transparent/none) are accepted by the design validators. */
export interface Rgba {
  r: number; // 0..1
  g: number;
  b: number;
  a: number;
}

export const COLOR_RE = /^(#[0-9a-fA-F]{3,4}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|transparent|none)$/;

/** Returns null for transparent / none / unparseable values. */
export function parseColor(input: string | null | undefined): Rgba | null {
  if (!input) return null;
  const v = input.trim().toLowerCase();
  if (v === 'transparent' || v === 'none' || !v.startsWith('#')) return null;
  let hex = v.slice(1);
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join('');
  if (hex.length !== 6 && hex.length !== 8) return null;
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  const c = { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? n(6) : 1 };
  return c.a <= 0 ? null : c;
}

/** SVG-safe colour attribute value (never echoes arbitrary user input into markup). */
export function svgColor(c: Rgba | null): string {
  if (!c) return 'none';
  const h = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}
