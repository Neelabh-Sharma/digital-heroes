/**
 * Print-area rules (BUILD_CONTRACT "Design coordinate model"), enforced on every design save and
 * again when a design is snapshotted for an order:
 *  - text: rotated bounding box inside the SAFE box
 *  - image / shape: rotated bounding box inside the BLEED box
 *  - font family in product.print.allowedFonts (empty = all supported) and sizes within limits
 * Text overflow is only a warning in the designer (it becomes an error for CSV rows).
 */
import { familyDef, SUPPORTED_FONTS } from './fonts';
import { rotatedBounds } from './paths';
import { fitText } from './text';

const TOL = 0.05; // mm

export interface PrintAreaIssue {
  path: string;
  elementId: string;
  code: 'OUT_OF_SAFE_AREA' | 'OUT_OF_BLEED_AREA' | 'FONT_NOT_ALLOWED' | 'FONT_SIZE_TOO_SMALL' | 'FONT_SIZE_TOO_LARGE' | 'ARTWORK_NOT_FOUND' | 'INVALID_ELEMENT';
  message: string;
}

export interface PrintRules {
  bleedMm: number;
  safeMm: number;
  allowedFonts?: string[] | null;
  minFontSizePt?: number | null;
  maxFontSizePt?: number | null;
}

interface ElementLike {
  id: string;
  type: string;
  name?: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number | null;
  [k: string]: unknown;
}

export function validatePrintArea(design: { widthMm: number; heightMm: number; elements: ElementLike[] }, rules: PrintRules) {
  const issues: PrintAreaIssue[] = [];
  const warnings: string[] = [];
  const { widthMm: w, heightMm: h } = design;
  const b = rules.bleedMm;
  const s = rules.safeMm;
  const allowed = rules.allowedFonts?.length ? rules.allowedFonts : SUPPORTED_FONTS;
  const minPt = rules.minFontSizePt ?? 0;
  const maxPt = rules.maxFontSizePt ?? Infinity;

  design.elements.forEach((el, i) => {
    const path = `elements.${i}`;
    const label = el.name ? `"${el.name}"` : el.id;
    const bb = rotatedBounds(el);
    const fmt = (v: number) => v.toFixed(1);
    if (el.type === 'text') {
      if (bb.minX < s - TOL || bb.minY < s - TOL || bb.maxX > w - s + TOL || bb.maxY > h - s + TOL) {
        issues.push({
          path,
          elementId: el.id,
          code: 'OUT_OF_SAFE_AREA',
          message: `Text ${label} must stay inside the safe area (${s}mm from the trim edge); its box spans ${fmt(bb.minX)},${fmt(bb.minY)} - ${fmt(bb.maxX)},${fmt(bb.maxY)} mm`,
        });
      }
      const fam = el.fontFamily as string | undefined;
      const def = familyDef(fam);
      if (!def || !allowed.some((a) => a.toLowerCase() === def.family.toLowerCase())) {
        issues.push({ path, elementId: el.id, code: 'FONT_NOT_ALLOWED', message: `Font "${fam ?? ''}" is not available for this product (allowed: ${allowed.join(', ')})` });
      }
      const size = el.fontSize as number | undefined;
      const fit = el.fit === 'shrink';
      const floor = fit && typeof el.minFontSize === 'number' ? (el.minFontSize as number) : size;
      const ceil = fit && typeof el.maxFontSize === 'number' ? Math.min(el.maxFontSize as number, size ?? Infinity) : size;
      if (floor !== undefined && floor < minPt) {
        issues.push({ path, elementId: el.id, code: 'FONT_SIZE_TOO_SMALL', message: `Text ${label} is ${floor}pt; this product needs at least ${minPt}pt` });
      }
      if (ceil !== undefined && ceil > maxPt) {
        issues.push({ path, elementId: el.id, code: 'FONT_SIZE_TOO_LARGE', message: `Text ${label} is ${ceil}pt; this product allows at most ${maxPt}pt` });
      }
      if (def) {
        const f = fitText(el as never, null, { minFontSizePt: rules.minFontSizePt ?? undefined });
        if (f.overflow) warnings.push(`Text ${label} does not fit its box`);
        if (f.missingChars.length) warnings.push(`Text ${label} uses characters not in ${def.family}: ${f.missingChars.join(' ')}`);
        if (def && (el.fontWeight ?? 400) === 700 && !def.weights.includes(700)) warnings.push(`${def.family} has no bold weight; regular is used`);
      }
    } else if (bb.minX < -b - TOL || bb.minY < -b - TOL || bb.maxX > w + b + TOL || bb.maxY > h + b + TOL) {
      issues.push({
        path,
        elementId: el.id,
        code: 'OUT_OF_BLEED_AREA',
        message: `${el.type === 'image' ? 'Image' : 'Shape'} ${label} extends beyond the bleed area (${b}mm outside the trim)`,
      });
    }
  });
  return { issues, warnings };
}
