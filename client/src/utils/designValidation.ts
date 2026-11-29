/**
 * Client-side mirror of the server's print-area validation (docs/BUILD_CONTRACT.md):
 *  - text: rotated bounding box inside the SAFE box; font family allowed; font sizes within limits
 *  - image / shape: rotated bounding box inside the BLEED box
 * Overflowing text is a warning in the designer (it is an error only for CSV rows).
 * Also parses the server's 422 DESIGN_OUT_OF_BOUNDS response into per-element issues.
 */
import type { ArtworkFile, DesignElement } from '@/types/api';
import { allowedBoxFor, rectContains, rotatedAabb, MM_PER_INCH, type PrintContext } from './designMath';
import { allowedFontsFor, resolveTextFit } from './designText';
import { elementLabel } from './designElements';

export type IssueSeverity = 'error' | 'warning';
export interface DesignIssue {
  elementId?: string;
  severity: IssueSeverity;
  code: string;
  message: string;
  source: 'client' | 'server';
}

export function effectiveDpi(el: DesignElement, file?: ArtworkFile): number | null {
  const wPx = file?.meta.widthPx ?? file?.preview.widthPx;
  const hPx = file?.meta.heightPx ?? file?.preview.heightPx;
  if (!wPx || !hPx || el.width <= 0 || el.height <= 0) return null;
  const dx = wPx / (el.width / MM_PER_INCH);
  const dy = hPx / (el.height / MM_PER_INCH);
  // contain draws the image smaller than the box on one axis (higher DPI = max); cover / stretch
  // enlarge it to the box on the worst axis (min).
  return Math.round(el.imageFit === 'contain' || !el.imageFit ? Math.max(dx, dy) : Math.min(dx, dy));
}

export function validateDesign(elements: DesignElement[], ctx: PrintContext, assets: Record<string, ArtworkFile | undefined> = {}): DesignIssue[] {
  const issues: DesignIssue[] = [];
  const fonts = new Set(allowedFontsFor(ctx).map((f) => f.family));
  for (const el of elements) {
    const label = `"${elementLabel(el)}"`;
    const box = allowedBoxFor(el.type, ctx);
    if (!rectContains(box, rotatedAabb(el))) {
      issues.push({
        elementId: el.id,
        severity: 'error',
        code: el.type === 'text' ? 'OUTSIDE_SAFE_AREA' : 'OUTSIDE_BLEED',
        message: el.type === 'text' ? `${label} extends outside the safe area (${ctx.safeMm} mm from trim).` : `${label} extends outside the bleed area.`,
        source: 'client',
      });
    }
    if (el.type === 'text') {
      if (!el.fontFamily || !fonts.has(el.fontFamily)) issues.push({ elementId: el.id, severity: 'error', code: 'FONT_NOT_ALLOWED', message: `${label} uses a font not available for this product.`, source: 'client' });
      const sizes: [string, number | undefined][] = [['Font size', el.fontSize], ['Minimum size', el.minFontSize], ['Maximum size', el.maxFontSize]];
      for (const [name, v] of sizes) {
        if (v != null && (v < ctx.minFontSizePt - 1e-6 || v > ctx.maxFontSizePt + 1e-6))
          issues.push({ elementId: el.id, severity: 'error', code: 'FONT_SIZE_OUT_OF_RANGE', message: `${label}: ${name.toLowerCase()} ${v}pt is outside ${ctx.minFontSizePt}-${ctx.maxFontSizePt}pt.`, source: 'client' });
      }
      if (!el.text?.trim()) issues.push({ elementId: el.id, severity: 'warning', code: 'EMPTY_TEXT', message: `${label} is empty.`, source: 'client' });
      else {
        const fit = resolveTextFit(el, ctx);
        if (fit.overflow)
          issues.push({
            elementId: el.id,
            severity: 'warning',
            code: 'TEXT_OVERFLOW',
            message: el.fit === 'shrink' ? `${label} does not fit even at ${fit.sizePt}pt - enlarge the box or shorten the text.` : `${label} is larger than its box - enable shrink-to-fit or enlarge the box.`,
            source: 'client',
          });
      }
    }
    if (el.type === 'image') {
      if (!el.artworkFile) issues.push({ elementId: el.id, severity: 'error', code: 'MISSING_ASSET', message: `${label} has no artwork file.`, source: 'client' });
      else {
        const file = assets[el.artworkFile];
        const dpi = file ? effectiveDpi(el, file) : null;
        if (dpi != null && dpi < ctx.dpi * 0.5)
          issues.push({ elementId: el.id, severity: 'warning', code: 'LOW_DPI', message: `${label} prints at about ${dpi} DPI (recommended ${ctx.dpi}). It may look soft.`, source: 'client' });
      }
    }
  }
  return issues;
}

/* ---------------- server 422 parsing ---------------- */

interface ServerDetail {
  elementId?: string;
  id?: string;
  path?: string;
  index?: number;
  code?: string;
  message?: string;
}

/**
 * Map a 422 DESIGN_OUT_OF_BOUNDS (or VALIDATION_ERROR) body to issues. Details may reference elements
 * by `elementId` / `id`, by array `index`, or by a path like "elements.3.x".
 */
export function parseServerIssues(err: unknown, elements: DesignElement[]): DesignIssue[] {
  const body = (err as { response?: { data?: { error?: { code?: string; message?: string; details?: unknown } } } })?.response?.data?.error;
  if (!body) return [];
  const raw = body.details;
  const list: ServerDetail[] = Array.isArray(raw) ? (raw as ServerDetail[]) : raw && typeof raw === 'object' && Array.isArray((raw as { elements?: unknown }).elements) ? ((raw as { elements: ServerDetail[] }).elements) : [];
  if (!list.length) return [{ severity: 'error', code: body.code ?? 'SERVER', message: body.message ?? 'The server rejected this design.', source: 'server' }];
  return list.map((d) => {
    let elementId = d.elementId ?? d.id;
    if (!elementId) {
      const idx = typeof d.index === 'number' ? d.index : d.path ? Number(/elements\.(\d+)/.exec(d.path)?.[1]) : NaN;
      if (Number.isFinite(idx)) elementId = elements[idx as number]?.id;
    }
    return { elementId, severity: 'error' as const, code: d.code ?? body.code ?? 'SERVER', message: d.message ?? body.message ?? 'Invalid element', source: 'server' as const };
  });
}
