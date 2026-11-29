/**
 * Element factories and persistence normalisation for the designer.
 */
import type { ArtworkFile, DesignElement } from '@/types/api';
import { constrainElement, round2, safeBox, bleedBox, type PrintContext } from './designMath';
import { allowedFontsFor } from './designText';

/** Brand + print-friendly swatches offered in every colour picker. */
export const BRAND_SWATCHES: { name: string; value: string }[] = [
  { name: 'Ink', value: '#141A26' },
  { name: 'Paper', value: '#F6F2EA' },
  { name: 'White', value: '#FFFFFF' },
  { name: 'Copper', value: '#C8642D' },
  { name: 'Forest', value: '#1F4D3A' },
  { name: 'Signal red', value: '#C62828' },
  { name: 'Race yellow', value: '#F2C200' },
  { name: 'Course blue', value: '#1E5AA8' },
  { name: 'Slate', value: '#6B7385' },
  { name: 'Black', value: '#000000' },
];

export const newElementId = () => `el_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;

export function createTextElement(ctx: PrintContext, preset: 'heading' | 'body' | 'token' = 'body', text?: string): DesignElement {
  const box = safeBox(ctx);
  const font = allowedFontsFor(ctx)[0]?.family ?? 'Inter';
  const sizePt = preset === 'heading' ? Math.min(ctx.maxFontSizePt, Math.max(ctx.minFontSizePt, Math.round(ctx.heightMm * 0.6))) : Math.max(ctx.minFontSizePt, Math.min(ctx.maxFontSizePt, 14));
  const width = Math.max(4, box.width * 0.8);
  const height = Math.max(4, Math.min(box.height * (preset === 'heading' ? 0.35 : 0.18), box.height));
  const el: DesignElement = {
    id: newElementId(),
    type: 'text',
    name: preset === 'heading' ? 'Heading' : preset === 'token' ? 'Variable text' : 'Text',
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height,
    rotation: 0,
    opacity: 1,
    text: text ?? (preset === 'heading' ? 'Heading' : 'Your text'),
    fontFamily: font,
    fontWeight: preset === 'heading' ? 700 : 400,
    fontSize: sizePt,
    fill: '#141A26',
    align: 'center',
    verticalAlign: 'middle',
    letterSpacing: 0,
    lineHeight: 1.15,
    fit: 'shrink',
    minFontSize: ctx.minFontSizePt,
    maxFontSize: ctx.maxFontSizePt,
    textTransform: 'none',
  };
  return constrainElement(el, ctx);
}

export function createShapeElement(ctx: PrintContext, shape: 'rect' | 'ellipse'): DesignElement {
  const size = Math.min(ctx.widthMm, ctx.heightMm) * 0.35;
  const el: DesignElement = {
    id: newElementId(),
    type: 'shape',
    name: shape === 'rect' ? 'Rectangle' : 'Ellipse',
    shape,
    x: (ctx.widthMm - size) / 2,
    y: (ctx.heightMm - size) / 2,
    width: size,
    height: size,
    rotation: 0,
    opacity: 1,
    fill: '#C8642D',
    stroke: '#141A26',
    strokeWidth: 0,
    cornerRadius: 0,
  };
  return constrainElement(el, ctx);
}

/** Background block covering the full bleed (common for race numbers / boards). */
export function createBleedBlock(ctx: PrintContext, fill: string): DesignElement {
  const b = bleedBox(ctx);
  return {
    id: newElementId(),
    type: 'shape',
    name: 'Colour block',
    shape: 'rect',
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height * 0.3,
    rotation: 0,
    opacity: 1,
    fill,
    strokeWidth: 0,
    cornerRadius: 0,
  };
}

/** Image element sized from the asset's aspect ratio (or page size for PDF/AI). */
export function createImageElement(ctx: PrintContext, file: ArtworkFile): DesignElement {
  const wPx = file.meta.widthPx ?? file.preview.widthPx;
  const hPx = file.meta.heightPx ?? file.preview.heightPx;
  let aspect = 1;
  if (wPx && hPx) aspect = wPx / hPx;
  else if (file.meta.pageWidthMm && file.meta.pageHeightMm) aspect = file.meta.pageWidthMm / file.meta.pageHeightMm;
  const maxW = ctx.widthMm * 0.6;
  const maxH = ctx.heightMm * 0.6;
  let width = maxW;
  let height = width / aspect;
  if (height > maxH) {
    height = maxH;
    width = height * aspect;
  }
  const el: DesignElement = {
    id: newElementId(),
    type: 'image',
    name: file.originalName.slice(0, 80),
    artworkFile: file._id,
    imageFit: 'contain',
    x: (ctx.widthMm - width) / 2,
    y: (ctx.heightMm - height) / 2,
    width,
    height,
    rotation: 0,
    opacity: 1,
  };
  return constrainElement(el, ctx);
}

export function duplicateElement(el: DesignElement, ctx: PrintContext): DesignElement {
  return constrainElement({ ...el, id: newElementId(), name: `${el.name ?? el.type} copy`, x: el.x + 2, y: el.y + 2, locked: false }, ctx);
}

const TEXT_KEYS: (keyof DesignElement)[] = ['text', 'fontFamily', 'fontWeight', 'fontSize', 'fill', 'align', 'verticalAlign', 'letterSpacing', 'lineHeight', 'fit', 'minFontSize', 'maxFontSize', 'textTransform'];
const IMAGE_KEYS: (keyof DesignElement)[] = ['artworkFile', 'imageFit'];
const SHAPE_KEYS: (keyof DesignElement)[] = ['shape', 'fill', 'stroke', 'strokeWidth', 'cornerRadius'];

/**
 * Persisted shape: only the keys relevant to the element type, numbers rounded, zIndex = layer order.
 * Keeps payloads small and avoids sending stray UI-only fields.
 */
export function normaliseForSave(elements: DesignElement[]): DesignElement[] {
  return elements.map((el, i) => {
    const out: DesignElement = {
      id: el.id,
      type: el.type,
      name: el.name?.slice(0, 80),
      x: round2(el.x),
      y: round2(el.y),
      width: Math.max(0.5, round2(el.width)),
      height: Math.max(0.5, round2(el.height)),
      rotation: round2(el.rotation || 0),
      opacity: el.opacity ?? 1,
      locked: !!el.locked,
      zIndex: i,
    };
    const keys = el.type === 'text' ? TEXT_KEYS : el.type === 'image' ? IMAGE_KEYS : SHAPE_KEYS;
    for (const k of keys) {
      const v = el[k];
      if (v !== undefined && v !== null && v !== '') (out as unknown as Record<string, unknown>)[k] = typeof v === 'number' ? Math.round(v * 100) / 100 : v;
    }
    if (el.type === 'text' && out.text === undefined) out.text = '';
    return out;
  });
}

/** Order elements by zIndex (stable) - server returns them in array order but templates may not. */
export function sortByZ(elements: DesignElement[]): DesignElement[] {
  return elements
    .map((el, i) => ({ el, i }))
    .sort((a, b) => (a.el.zIndex ?? a.i) - (b.el.zIndex ?? b.i) || a.i - b.i)
    .map((x) => ({ ...x.el, id: x.el.id || newElementId(), rotation: x.el.rotation ?? 0 }));
}

export function elementLabel(el: DesignElement): string {
  if (el.name) return el.name;
  if (el.type === 'text') return (el.text || 'Text').split('\n')[0].slice(0, 32);
  if (el.type === 'image') return 'Image';
  return el.shape === 'ellipse' ? 'Ellipse' : 'Rectangle';
}
