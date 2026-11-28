/**
 * CONTRACT shared by designs, proofs, production and CSV modules.
 *
 * A DesignSnapshot is a self-contained, immutable copy of everything required to render an item.
 * It is produced by `snapshotFromDesign()` (designs module) when an order is placed and is stored
 * on OrderItem.designSnapshot and ProofVersion.designSnapshot.
 */
import type { IDesignElement } from '../../models/DesignElement';

export type ElementSnapshot = Omit<IDesignElement, 'artworkFile'> & {
  /** stringified ArtworkFile id for image elements */
  artworkFile?: string | null;
};

export interface DesignSnapshot {
  designId?: string;
  designVersion?: number;
  productId: string;
  productName: string;
  categorySlug: string;
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  safeMm: number;
  dpi: number;
  shape: 'rect' | 'rounded' | 'circle';
  cornerRadiusMm: number;
  background: string;
  elements: ElementSnapshot[];
  placeholders: string[];
  /** artworkFile id -> sha256 checksum, so proof checksums cover binary assets too */
  assetChecksums: Record<string, string>;
}

export interface RenderOptions {
  /** CSV row values for {{placeholder}} substitution */
  variables?: Record<string, string>;
  /** default true for print outputs */
  includeBleed?: boolean;
  /** draw trim/safe guides (proofs only - never on print files) */
  showGuides?: boolean;
  /** diagonal watermark text (proofs only) */
  watermark?: string;
  /** raster resolution for PNG outputs (defaults to snapshot.dpi) */
  dpi?: number;
  /** add crop marks outside bleed (PDF only) */
  cropMarks?: boolean;
}

export interface TextFitResult {
  elementId: string;
  requestedSize: number;
  finalSize: number;
  overflow: boolean;
}

export interface RenderResult {
  buffer: Buffer;
  contentType: 'application/pdf' | 'image/png' | 'image/svg+xml';
  widthPx?: number;
  heightPx?: number;
  pageWidthMm: number;
  pageHeightMm: number;
  fits: TextFitResult[];
  warnings: string[];
}
