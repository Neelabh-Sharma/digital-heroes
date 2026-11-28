/**
 * Server-side render engine - PUBLIC API (contract). Implementation owned by the render module.
 * Design JSON -> SVG (vector, text converted to glyph paths) -> PNG via sharp / PDF via pdf-lib.
 */
import type { DesignSnapshot, RenderOptions, RenderResult } from './types';

export * from './types';

const notImplemented = (): never => {
  throw new Error('Render engine not implemented yet');
};

/** Vector SVG of the design (trim + optional bleed). */
export async function renderSvg(_snapshot: DesignSnapshot, _opts: RenderOptions = {}): Promise<RenderResult> {
  return notImplemented();
}

/** High-resolution PNG at opts.dpi (default snapshot.dpi), including bleed by default. */
export async function renderPng(_snapshot: DesignSnapshot, _opts: RenderOptions = {}): Promise<RenderResult> {
  return notImplemented();
}

/** Print-ready PDF: page = trim + bleed, TrimBox/BleedBox set, vector text, embedded images/PDFs. */
export async function renderPdf(_snapshot: DesignSnapshot, _opts: RenderOptions = {}): Promise<RenderResult> {
  return notImplemented();
}

/** Customer proof preview PNG (~1600px long edge) with trim/safe guides and a watermark. */
export async function renderProofPreview(_snapshot: DesignSnapshot, _opts: RenderOptions = {}): Promise<RenderResult> {
  return notImplemented();
}
