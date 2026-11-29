/**
 * One design element on the Konva stage. The node is a Group placed at the box CENTRE with
 * offset (w/2, h/2) so Konva's rotation matches the contract (rotation about the box centre).
 * Children are drawn in local box coordinates [0, w] x [0, h] (mm - the parent group is scaled).
 */
import { memo, useMemo, useRef, type MutableRefObject } from 'react';
import { Ellipse, Group, Image as KImage, Line, Rect, Text } from 'react-konva';
import type Konva from 'konva';
import useImage from 'use-image';
import type { ArtworkFile, DesignElement } from '@/types/api';
import { allowedBoxFor, clampCentre, ptToMm, rotatedHalfExtents, toMm, toStage, type PrintContext, type ViewTransform } from '@/utils/designMath';
import { displayText, resolveTextFit } from '@/utils/designText';
import { snapCentre, snappingSuspended, touchingLines, NO_SNAP, type SnapLines, type SnapTargets } from '@/utils/designSnap';

export interface CanvasElementProps {
  el: DesignElement;
  ctx: PrintContext;
  viewRef: MutableRefObject<ViewTransform>;
  asset?: ArtworkFile;
  vars: Record<string, string> | null;
  issue?: 'error' | 'warning';
  hovered: boolean;
  fontsTick: number;
  onSelect: (id: string) => void;
  onEditText: (id: string) => void;
  onHover: (id: string | null) => void;
  onChange: (id: string, patch: Partial<DesignElement>) => void;
  /** snap targets for dragging `id` (trim / safe / other elements), read once per drag */
  getSnapTargets: (id: string) => SnapTargets;
  /** guide lines the dragged element currently sits on (empty = none) */
  onSnap: (lines: SnapLines) => void;
  onDragEnd: () => void;
  registerNode: (id: string, node: Konva.Group | null) => void;
}

const SNAP_PX = 6;

function TextContent({ el, ctx, vars, fontsTick }: { el: DesignElement; ctx: PrintContext; vars: Record<string, string> | null; fontsTick: number }) {
  // fontsTick forces re-measurement once web fonts are ready
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fit = useMemo(() => resolveTextFit(el, ctx, vars), [el, ctx, vars, fontsTick]);
  const text = displayText(el, vars);
  return (
    <Text
      x={0}
      y={0}
      width={el.width}
      height={el.height}
      text={text}
      fontFamily={el.fontFamily || 'Inter'}
      fontStyle={el.fontWeight === 700 ? 'bold' : 'normal'}
      fontSize={ptToMm(fit.sizePt)}
      fill={el.fill || '#111111'}
      align={el.align || 'left'}
      verticalAlign={el.verticalAlign || 'top'}
      lineHeight={el.lineHeight ?? 1.2}
      letterSpacing={ptToMm(el.letterSpacing ?? 0)}
      wrap="none"
      listening={false}
      perfectDrawEnabled={false}
    />
  );
}

/** Honest stand-in for artwork the browser cannot preview (PDF / AI) or that failed to load. */
function AssetPlaceholder({ el, label, sub }: { el: DesignElement; label: string; sub: string }) {
  const fs = Math.max(0.8, Math.min(el.height * 0.14, el.width * 0.09, 5));
  return (
    <>
      <Rect width={el.width} height={el.height} fill="#EDE6DA" stroke="#9AA0AE" strokeWidth={1} strokeScaleEnabled={false} dash={[4, 3]} listening={false} />
      <Line points={[0, 0, el.width, el.height]} stroke="#C9C0B1" strokeWidth={1} strokeScaleEnabled={false} listening={false} />
      <Line points={[el.width, 0, 0, el.height]} stroke="#C9C0B1" strokeWidth={1} strokeScaleEnabled={false} listening={false} />
      <Rect x={el.width * 0.08} y={el.height / 2 - fs * 1.4} width={el.width * 0.84} height={fs * 2.8} fill="#FBF9F5" opacity={0.92} cornerRadius={fs * 0.3} listening={false} />
      <Text
        x={el.width * 0.08}
        y={el.height / 2 - fs * 1.4}
        width={el.width * 0.84}
        height={fs * 2.8}
        text={`${label}\n${sub}`}
        align="center"
        verticalAlign="middle"
        fontFamily="JetBrains Mono"
        fontSize={fs}
        lineHeight={1.25}
        fill="#3A4458"
        wrap="none"
        listening={false}
      />
    </>
  );
}

function ImageContent({ el, asset }: { el: DesignElement; asset?: ArtworkFile }) {
  const canPreview = !!asset?.preview.supported && !!asset.previewUrl;
  const [img, status] = useImage(canPreview ? (asset!.previewUrl as string) : '');
  if (!asset) return <AssetPlaceholder el={el} label="Loading artwork…" sub="" />;
  if (!canPreview) return <AssetPlaceholder el={el} label={`${asset.kind.toUpperCase()} artwork`} sub="vector · no screen preview" />;
  if (status === 'failed') return <AssetPlaceholder el={el} label="Preview unavailable" sub={asset.originalName.slice(0, 28)} />;
  if (!img) return <AssetPlaceholder el={el} label="Loading…" sub="" />;

  const iw = img.naturalWidth || 1;
  const ih = img.naturalHeight || 1;
  const fit = el.imageFit ?? 'contain';
  if (fit === 'stretch') return <KImage image={img} width={el.width} height={el.height} listening={false} />;
  if (fit === 'cover') {
    const s = Math.max(el.width / iw, el.height / ih);
    const cw = el.width / s;
    const ch = el.height / s;
    return <KImage image={img} width={el.width} height={el.height} crop={{ x: (iw - cw) / 2, y: (ih - ch) / 2, width: cw, height: ch }} listening={false} />;
  }
  const s = Math.min(el.width / iw, el.height / ih);
  const dw = iw * s;
  const dh = ih * s;
  return <KImage image={img} x={(el.width - dw) / 2} y={(el.height - dh) / 2} width={dw} height={dh} listening={false} />;
}

function ShapeContent({ el }: { el: DesignElement }) {
  const stroke = el.strokeWidth && el.strokeWidth > 0 ? el.stroke || '#141A26' : undefined;
  if (el.shape === 'ellipse')
    return <Ellipse x={el.width / 2} y={el.height / 2} radiusX={el.width / 2} radiusY={el.height / 2} fill={el.fill || 'transparent'} stroke={stroke} strokeWidth={el.strokeWidth || 0} listening={false} />;
  return (
    <Rect
      width={el.width}
      height={el.height}
      fill={el.fill || 'transparent'}
      stroke={stroke}
      strokeWidth={el.strokeWidth || 0}
      cornerRadius={Math.min(el.cornerRadius ?? 0, el.width / 2, el.height / 2)}
      listening={false}
    />
  );
}

function CanvasElementImpl(p: CanvasElementProps) {
  const { el, ctx, viewRef } = p;
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;

  const targets = useRef<SnapTargets | null>(null);
  const lines = useRef<SnapLines>(NO_SNAP);

  /**
   * Keep the rotated bounding box inside the allowed box and snap its edges / centre to the
   * trim, centre lines, safe margin and other elements (hold Alt to place freely).
   */
  const dragBound = (pos: Konva.Vector2d): Konva.Vector2d => {
    const v = viewRef.current;
    const box = allowedBoxFor(el.type, ctx);
    const { hw, hh } = rotatedHalfExtents(el.width, el.height, el.rotation || 0);
    let c = clampCentre(toMm(pos, v), hw, hh, box);
    if (targets.current && !snappingSuspended()) {
      c = clampCentre(snapCentre(c, hw, hh, targets.current, SNAP_PX / v.scale), hw, hh, box);
      lines.current = touchingLines(c, hw, hh, targets.current);
    } else lines.current = NO_SNAP;
    return toStage(c, v);
  };

  const onTransform = (e: Konva.KonvaEventObject<Event>) => {
    const node = e.target as Konva.Group;
    const sx = Math.abs(node.scaleX());
    const sy = Math.abs(node.scaleY());
    node.scaleX(1);
    node.scaleY(1);
    const width = Math.max(1, el.width * sx);
    const height = Math.max(1, el.height * sy);
    const patch: Partial<DesignElement> = { x: node.x() - width / 2, y: node.y() - height / 2, width, height, rotation: node.rotation() };
    // Corner-dragging a fixed-size text box scales the type with it (like pro tools);
    // side handles only change the box, and shrink-to-fit text adapts automatically.
    const anchor = node.getStage()?.findOne<Konva.Transformer>('Transformer')?.getActiveAnchor() ?? '';
    if (el.type === 'text' && el.fit !== 'shrink' && /^(top|bottom)-(left|right)$/.test(anchor) && Math.abs(sy - 1) > 1e-3) patch.fontSize = Math.round((el.fontSize ?? 12) * sy * 10) / 10;
    p.onChange(el.id, patch);
  };

  const outline = p.issue === 'error' ? '#D64545' : p.issue === 'warning' ? '#D89A1E' : p.hovered ? '#C8642D' : undefined;

  return (
    <Group
      ref={(n) => p.registerNode(el.id, n)}
      id={el.id}
      name="design-element"
      x={cx}
      y={cy}
      offsetX={el.width / 2}
      offsetY={el.height / 2}
      rotation={el.rotation || 0}
      opacity={el.opacity ?? 1}
      draggable={!el.locked}
      dragBoundFunc={dragBound}
      onMouseDown={(e) => {
        e.cancelBubble = true;
        p.onSelect(el.id);
      }}
      onTouchStart={(e) => {
        e.cancelBubble = true;
        p.onSelect(el.id);
      }}
      onDblClick={() => el.type === 'text' && p.onEditText(el.id)}
      onDblTap={() => el.type === 'text' && p.onEditText(el.id)}
      onMouseEnter={(e) => {
        p.onHover(el.id);
        const c = e.target.getStage()?.container();
        if (c) c.style.cursor = el.locked ? 'default' : 'move';
      }}
      onMouseLeave={(e) => {
        p.onHover(null);
        const c = e.target.getStage()?.container();
        if (c) c.style.cursor = '';
      }}
      onDragStart={() => {
        targets.current = p.getSnapTargets(el.id);
      }}
      onDragMove={(e) => {
        const n = e.target;
        p.onSnap(lines.current);
        p.onChange(el.id, { x: n.x() - el.width / 2, y: n.y() - el.height / 2 });
      }}
      onDragEnd={() => {
        targets.current = null;
        lines.current = NO_SNAP;
        p.onDragEnd();
      }}
      onTransform={onTransform}
    >
      {/* hit area: the whole box is clickable even where glyphs are thin */}
      <Rect width={el.width} height={el.height} fill="transparent" />
      {el.type === 'text' && <TextContent el={el} ctx={ctx} vars={p.vars} fontsTick={p.fontsTick} />}
      {el.type === 'image' && <ImageContent el={el} asset={p.asset} />}
      {el.type === 'shape' && <ShapeContent el={el} />}
      {outline && (
        <Rect width={el.width} height={el.height} stroke={outline} strokeWidth={p.issue ? 1.5 : 1} strokeScaleEnabled={false} dash={p.issue ? [5, 3] : undefined} listening={false} />
      )}
    </Group>
  );
}

export const CanvasElement = memo(CanvasElementImpl);
