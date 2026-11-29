import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { fitText, renderPdf, renderPng, renderProofPreview, renderSvg } from '../src/services/render';
import { baseSnapshot } from './s2fixtures';

const PT = 72 / 25.4;

const snap = baseSnapshot({
  elements: [
    { id: 'bib', type: 'text', x: 10, y: 10, width: 130, height: 45, rotation: 0, text: '{{bib}}', fontFamily: 'Oswald', fontWeight: 700, fontSize: 90, fill: '#111111', align: 'center', verticalAlign: 'middle', fit: 'shrink', minFontSize: 20 } as never,
    { id: 'name', type: 'text', x: 10, y: 60, width: 130, height: 25, rotation: 12, text: 'Asha Rao', fontFamily: 'Playfair Display', fontSize: 24, fill: '#1d4ed8', align: 'left' } as never,
    { id: 'box', type: 'shape', shape: 'rect', x: -3, y: -3, width: 20, height: 20, rotation: 0, fill: '#ef4444', opacity: 0.5 } as never,
  ],
  placeholders: ['bib'],
});

describe('render engine', () => {
  it('PDF page = trim + bleed with TrimBox and BleedBox set', async () => {
    const r = await renderPdf(snap, { variables: { bib: '1234' } });
    expect(r.contentType).toBe('application/pdf');
    expect(r.pageWidthMm).toBeCloseTo(156);
    expect(r.pageHeightMm).toBeCloseTo(106);
    const doc = await PDFDocument.load(r.buffer);
    const page = doc.getPage(0);
    expect(page.getWidth()).toBeCloseTo(156 * PT, 2);
    expect(page.getHeight()).toBeCloseTo(106 * PT, 2);
    const trim = page.getTrimBox();
    expect(trim.x).toBeCloseTo(3 * PT, 2);
    expect(trim.width).toBeCloseTo(150 * PT, 2);
    expect(trim.height).toBeCloseTo(100 * PT, 2);
    const bleed = page.getBleedBox();
    expect(bleed.width).toBeCloseTo(156 * PT, 2);
  });

  it('crop marks enlarge the media box but keep trim/bleed boxes exact', async () => {
    const r = await renderPdf(snap, { cropMarks: true });
    const page = (await PDFDocument.load(r.buffer)).getPage(0);
    expect(page.getWidth()).toBeCloseTo((156 + 20) * PT, 2);
    expect(page.getTrimBox().width).toBeCloseTo(150 * PT, 2);
    expect(page.getBleedBox().x).toBeCloseTo(10 * PT, 2);
  });

  it('text is converted to vector paths (no fonts embedded, no <text> in SVG)', async () => {
    const pdf = await renderPdf(snap, { variables: { bib: '42' } });
    const page = (await PDFDocument.load(pdf.buffer)).getPage(0);
    const fonts = page.node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict);
    expect(fonts?.keys().length ?? 0).toBe(0);
    const svg = (await renderSvg(snap, { variables: { bib: '42' } })).buffer.toString('utf8');
    expect(svg).not.toMatch(/<text/);
    expect((svg.match(/<path /g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(svg).toMatch(/width="156mm" height="106mm"/);
  });

  it('PNG pixel size = (w + 2b) / 25.4 * dpi', async () => {
    for (const dpi of [150, 300]) {
      const r = await renderPng(snap, { dpi, variables: { bib: '7' } });
      const meta = await sharp(r.buffer).metadata();
      expect(meta.width).toBe(Math.round((156 / 25.4) * dpi));
      expect(meta.height).toBe(Math.round((106 / 25.4) * dpi));
      expect(r.widthPx).toBe(meta.width);
    }
    const noBleed = await renderPng(snap, { dpi: 100, includeBleed: false });
    expect(noBleed.widthPx).toBe(Math.round((150 / 25.4) * 100));
  });

  it('proof preview is ~1600px on the long edge', async () => {
    const r = await renderProofPreview(snap, { variables: { bib: '1' } });
    expect(Math.max(r.widthPx!, r.heightPx!)).toBe(1600);
  });

  it('shrink-to-fit reduces long values and reports overflow below the minimum', () => {
    const el = snap.elements[0] as never;
    const short = fitText(el, { bib: '7' });
    expect(short.overflow).toBe(false);
    const long = fitText(el, { bib: '1234567890' });
    expect(long.finalSize).toBeLessThan(short.finalSize);
    expect(long.finalSize).toBeGreaterThanOrEqual(20);
    expect(long.overflow).toBe(false);
    expect(long.widthMm).toBeLessThanOrEqual(130.01);
    const huge = fitText(el, { bib: 'X'.repeat(80) });
    expect(huge.finalSize).toBe(20);
    expect(huge.overflow).toBe(true);
    // fit: none never shrinks
    const fixed = fitText({ ...(el as object), fit: 'none' } as never, { bib: '1234567890' });
    expect(fixed.finalSize).toBe(90);
    expect(fixed.overflow).toBe(true);
  });

  it('reports glyphs missing from the font and the overflow in render results', async () => {
    const f = fitText({ id: 't', text: 'Hi 世', fontFamily: 'Inter', fontSize: 12, width: 50, height: 10 } as never);
    expect(f.missingChars).toContain('世');
    const r = await renderPdf(snap, { variables: { bib: 'X'.repeat(80) } });
    expect(r.fits.find((x) => x.elementId === 'bib')!.overflow).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/overflows/);
  });
});
