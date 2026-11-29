/**
 * Designer font registry. The same seven families are served to the browser by @fontsource CSS,
 * and parsed here (WOFF) with opentype.js so the server can measure text with real metrics and
 * convert glyphs into vector outlines. Each family loads its `latin` subset first and `latin-ext`
 * as a per-glyph fallback (accented names etc.).
 */
import fs from 'fs';
import opentype from 'opentype.js';

export interface FontFamilyDef {
  family: string;
  pkg: string;
  weights: (400 | 700)[];
}

export const FONT_FAMILIES: FontFamilyDef[] = [
  { family: 'Inter', pkg: 'inter', weights: [400, 700] },
  { family: 'Space Grotesk', pkg: 'space-grotesk', weights: [400, 700] },
  { family: 'Oswald', pkg: 'oswald', weights: [400, 700] },
  { family: 'Roboto Slab', pkg: 'roboto-slab', weights: [400, 700] },
  { family: 'Bebas Neue', pkg: 'bebas-neue', weights: [400] },
  { family: 'Playfair Display', pkg: 'playfair-display', weights: [400, 700] },
  { family: 'JetBrains Mono', pkg: 'jetbrains-mono', weights: [400, 700] },
];
export const SUPPORTED_FONTS = FONT_FAMILIES.map((f) => f.family);
export const DEFAULT_FONT = 'Inter';

/** A loaded face: primary subset + fallbacks, with metrics taken from the primary. */
export interface LoadedFont {
  family: string;
  weight: 400 | 700;
  /** true when the requested weight was not available and a different weight is used */
  substituted: boolean;
  faces: opentype.Font[];
  unitsPerEm: number;
  ascender: number;
  descender: number;
}

const faceCache = new Map<string, opentype.Font | null>();
const fontCache = new Map<string, LoadedFont>();

function loadFace(pkg: string, subset: string, weight: number): opentype.Font | null {
  const id = `${pkg}/${subset}/${weight}`;
  if (faceCache.has(id)) return faceCache.get(id)!;
  let face: opentype.Font | null = null;
  try {
    const file = require.resolve(`@fontsource/${pkg}/files/${pkg}-${subset}-${weight}-normal.woff`);
    const buf = fs.readFileSync(file);
    face = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  } catch {
    face = null;
  }
  faceCache.set(id, face);
  return face;
}

export function familyDef(family: string | null | undefined): FontFamilyDef | undefined {
  if (!family) return undefined;
  return FONT_FAMILIES.find((f) => f.family.toLowerCase() === family.toLowerCase());
}

/**
 * Resolve a family/weight to parsed font faces. Unknown families fall back to Inter and
 * unavailable weights (Bebas Neue 700) fall back to the nearest available weight; both are
 * flagged via `substituted` / family so callers can surface a warning.
 */
export function getFont(family: string | null | undefined, weight: number | null | undefined = 400): LoadedFont {
  const def = familyDef(family) ?? familyDef(DEFAULT_FONT)!;
  const want = (weight === 700 ? 700 : 400) as 400 | 700;
  const use = def.weights.includes(want) ? want : def.weights[0];
  const id = `${def.family}/${use}`;
  const cached = fontCache.get(id);
  if (cached) return { ...cached, substituted: use !== want || def.family.toLowerCase() !== (family ?? '').toLowerCase() };

  const faces = [loadFace(def.pkg, 'latin', use), loadFace(def.pkg, 'latin-ext', use)].filter((f): f is opentype.Font => !!f);
  if (!faces.length) throw new Error(`Font files for ${def.family} ${use} could not be loaded`);
  const primary = faces[0];
  const loaded: LoadedFont = {
    family: def.family,
    weight: use,
    substituted: false,
    faces,
    unitsPerEm: primary.unitsPerEm,
    ascender: primary.ascender,
    descender: primary.descender,
  };
  fontCache.set(id, loaded);
  return { ...loaded, substituted: use !== want || def.family.toLowerCase() !== (family ?? '').toLowerCase() };
}

/** Find the face providing a glyph for `ch` (null when no face has it). */
export function faceFor(font: LoadedFont, ch: string): { face: opentype.Font; glyph: opentype.Glyph } | null {
  for (const face of font.faces) {
    const idx = face.charToGlyphIndex(ch);
    if (idx > 0) return { face, glyph: face.glyphs.get(idx) };
  }
  return null;
}
