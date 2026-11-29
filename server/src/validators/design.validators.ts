import { z } from 'zod';
import { Types } from 'mongoose';
import { COLOR_RE } from '../services/render/color';

const objectId = z.string().refine((v) => Types.ObjectId.isValid(v), 'Invalid id');
const color = z.string().trim().regex(COLOR_RE, 'Colour must be a hex value (#rgb, #rrggbb, #rrggbbaa) or "transparent"');
const finite = z.number().finite();

/** Mirrors models/DesignElement.ts. Colours are restricted to hex so nothing unescaped reaches SVG. */
export const designElementSchema = z
  .object({
    id: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, 'Element id may only contain letters, digits, _ and -'),
    type: z.enum(['text', 'image', 'shape']),
    name: z.string().max(80).optional(),
    x: finite.min(-10000).max(10000),
    y: finite.min(-10000).max(10000),
    width: finite.min(0.5).max(10000),
    height: finite.min(0.5).max(10000),
    rotation: finite.min(-360).max(360).default(0),
    opacity: finite.min(0).max(1).default(1),
    locked: z.boolean().optional(),
    zIndex: z.number().int().min(-10000).max(10000).default(0),
    text: z.string().max(2000).optional(),
    fontFamily: z.string().max(60).optional(),
    fontWeight: z.union([z.literal(400), z.literal(700)]).optional(),
    fontSize: finite.min(1).max(1000).optional(),
    fill: color.optional(),
    align: z.enum(['left', 'center', 'right']).optional(),
    verticalAlign: z.enum(['top', 'middle', 'bottom']).optional(),
    letterSpacing: finite.min(-20).max(100).optional(),
    lineHeight: finite.min(0.6).max(4).optional(),
    fit: z.enum(['none', 'shrink']).optional(),
    minFontSize: finite.min(1).max(1000).optional(),
    maxFontSize: finite.min(1).max(1000).optional(),
    textTransform: z.enum(['none', 'uppercase']).optional(),
    artworkFile: objectId.optional().nullable(),
    imageFit: z.enum(['contain', 'cover', 'stretch']).optional(),
    shape: z.enum(['rect', 'ellipse']).optional(),
    stroke: color.optional(),
    strokeWidth: finite.min(0).max(50).optional(),
    cornerRadius: finite.min(0).max(10000).optional(),
  })
  .strip()
  .superRefine((el, ctx) => {
    if (el.type === 'text' && el.fontSize === undefined) ctx.addIssue({ code: 'custom', path: ['fontSize'], message: 'Text elements need a fontSize' });
    if (el.type === 'image' && !el.artworkFile) ctx.addIssue({ code: 'custom', path: ['artworkFile'], message: 'Image elements need an artworkFile' });
    if (el.minFontSize !== undefined && el.maxFontSize !== undefined && el.minFontSize > el.maxFontSize) {
      ctx.addIssue({ code: 'custom', path: ['minFontSize'], message: 'minFontSize cannot exceed maxFontSize' });
    }
  });

const elements = z
  .array(designElementSchema)
  .max(300)
  .superRefine((els, ctx) => {
    const seen = new Set<string>();
    els.forEach((e, i) => {
      if (seen.has(e.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `Duplicate element id "${e.id}"` });
      seen.add(e.id);
    });
  });

export const createDesignSchema = z.object({
  productId: objectId,
  templateId: objectId.optional(),
  name: z.string().trim().min(1).max(120).default('Untitled design'),
  widthMm: finite.min(5).max(10000),
  heightMm: finite.min(5).max(10000),
  background: color.default('#ffffff'),
  elements: elements.default([]),
  configuration: z.record(z.unknown()).optional(),
});

export const updateDesignSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    widthMm: finite.min(5).max(10000),
    heightMm: finite.min(5).max(10000),
    background: color,
    elements,
    configuration: z.record(z.unknown()),
    /** optimistic concurrency: reject the save if the stored version moved on */
    version: z.number().int().min(1),
  })
  .partial();

export const designIdParams = z.object({ id: objectId });

export const listDesignsQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  product: objectId.optional(),
});

export const previewDesignSchema = z.object({
  variables: z.record(z.string().max(500)).optional(),
});

export const exportDesignQuery = z.object({ format: z.enum(['svg', 'pdf', 'png']).default('pdf') });

export type CreateDesignInput = z.infer<typeof createDesignSchema>;
export type UpdateDesignInput = z.infer<typeof updateDesignSchema>;
export type DesignElementInput = z.infer<typeof designElementSchema>;
