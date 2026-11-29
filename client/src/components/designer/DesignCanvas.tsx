/**
 * The designer stage: responsive fit-to-container zoom (+/-, reset, ctrl/cmd+wheel, pinch),
 * pan (drag empty space / wheel), mm rulers, print guides, elements and the copper Transformer.
 *
 * View model: a single Group in mm space is translated to `view.(x,y)` and scaled by
 * `view.scale` (px per mm), so every element / guide uses contract mm coordinates directly.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Group, Layer, Rect, Shape, Stage, Transformer } from 'react-konva';
import type Konva from 'konva';
import { ChevronUp, Eye, EyeOff, Maximize, Minus, Plus } from 'lucide-react';
import type { ArtworkFile, DesignElement } from '@/types/api';
import { useDesigner } from '@/hooks/useDesignerStore';
import {
  allowedBoxFor,
  bleedBox,
  clamp,
  CSS_PX_PER_MM,
  fitScale,
  rectContains,
  rotatedAabb,
  rotatedHalfExtents,
  rulerStep,
  toMm,
  transformerBoxToMm,
  type ViewTransform,
} from '@/utils/designMath';
import { NO_SNAP, sameSnap, snapTargets, type SnapLines } from '@/utils/designSnap';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/misc';
import { CanvasElement } from './CanvasElement';
import { CanvasGuides, drawRulers, GUIDE_COLOURS, RULER_PX } from './CanvasGuides';
import { cn } from '@/lib/utils';

const MIN_SCALE = 0.25; // px per mm
const MAX_SCALE = 80;
const PAD_PX = 36;
const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

export interface DesignCanvasProps {
  assets: Record<string, ArtworkFile | undefined>;
  fontsTick: number;
  issuesByElement: Record<string, 'error' | 'warning'>;
  onEditText: (id: string) => void;
  className?: string;
}

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect;
      setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

function Kbd({ children }: { children: string }) {
  return <kbd className="ml-auto rounded border bg-paper-50 px-1 font-mono text-[9px] text-ink-400">{children}</kbd>;
}

function LegendItem({ colour, label, dashed, title }: { colour: string; label: string; dashed?: boolean; title: string }) {
  return (
    <span className="flex items-center gap-1.5" title={title}>
      <span className="block h-0 w-4 border-t-2" style={{ borderColor: colour, borderStyle: dashed ? 'dashed' : 'solid' }} />
      {label}
    </span>
  );
}

export function DesignCanvas({ assets, fontsTick, issuesByElement, onEditText, className }: DesignCanvasProps) {
  const ctx = useDesigner((s) => s.ctx);
  const elements = useDesigner((s) => s.elements);
  const background = useDesigner((s) => s.background);
  const selectedId = useDesigner((s) => s.selectedId);
  const previewVars = useDesigner((s) => s.previewVars);
  const select = useDesigner((s) => s.select);
  const updateElement = useDesigner((s) => s.updateElement);

  const [containerRef, size] = useElementSize<HTMLDivElement>();
  const [zoom, setZoom] = useState(1); // relative to fit
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hovered, setHovered] = useState<string | null>(null);
  const [snap, setSnap] = useState<SnapLines>(NO_SNAP);
  const [showGuides, setShowGuides] = useState(true);
  const trRef = useRef<Konva.Transformer>(null);
  const nodes = useRef(new Map<string, Konva.Group>());
  const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

  // ---- view transform ----
  const bleed = ctx ? bleedBox(ctx) : { x: 0, y: 0, width: 100, height: 100 };
  const base = ctx && size.width ? fitScale(size.width - RULER_PX, size.height - RULER_PX, bleed.width, bleed.height, PAD_PX) : 1;
  const scale = clamp(base * zoom, MIN_SCALE, MAX_SCALE);
  const view: ViewTransform = useMemo(
    () => ({
      scale,
      x: RULER_PX + (size.width - RULER_PX) / 2 - ((ctx?.widthMm ?? 0) / 2) * scale + pan.x,
      y: RULER_PX + (size.height - RULER_PX) / 2 - ((ctx?.heightMm ?? 0) / 2) * scale + pan.y,
    }),
    [scale, size.width, size.height, ctx?.widthMm, ctx?.heightMm, pan.x, pan.y],
  );
  const viewRef = useRef(view);
  viewRef.current = view;

  /** Zoom to an absolute scale, keeping the stage point `at` fixed on screen. */
  const zoomTo = useCallback(
    (nextScale: number, at?: { x: number; y: number }) => {
      const v = viewRef.current;
      const s = clamp(nextScale, MIN_SCALE, MAX_SCALE);
      const p = at ?? { x: RULER_PX + (size.width - RULER_PX) / 2, y: RULER_PX + (size.height - RULER_PX) / 2 };
      const mmPt = toMm(p, v);
      const baseX = RULER_PX + (size.width - RULER_PX) / 2 - ((ctx?.widthMm ?? 0) / 2) * s;
      const baseY = RULER_PX + (size.height - RULER_PX) / 2 - ((ctx?.heightMm ?? 0) / 2) * s;
      setZoom(s / base);
      setPan({ x: p.x - mmPt.x * s - baseX, y: p.y - mmPt.y * s - baseY });
    },
    [size.width, size.height, ctx?.widthMm, ctx?.heightMm, base],
  );
  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  // reset the view when the document size changes
  useEffect(resetView, [ctx?.widthMm, ctx?.heightMm, resetView]);

  // ---- transformer attachment ----
  const selected = elements.find((e) => e.id === selectedId) ?? null;
  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    const node = selectedId ? nodes.current.get(selectedId) : undefined;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selectedId, elements]);

  const registerNode = useCallback((id: string, node: Konva.Group | null) => {
    if (node) nodes.current.set(id, node);
    else nodes.current.delete(id);
  }, []);
  const onChange = useCallback((id: string, patch: Partial<DesignElement>) => updateElement(id, patch), [updateElement]);
  const elementsRef = useRef(elements);
  elementsRef.current = elements;
  const getSnapTargets = useCallback(
    (id: string) => snapTargets(ctx!, elementsRef.current.filter((e) => e.id !== id)),
    [ctx],
  );
  const onSnap = useCallback((lines: SnapLines) => setSnap((s) => (sameSnap(s, lines) ? s : lines)), []);
  const onDragEnd = useCallback(() => setSnap(NO_SNAP), []);

  /** Reject transforms that would push the rotated box outside its allowed print area. */
  const boundBox = useCallback(
    (oldBox: { x: number; y: number; width: number; height: number; rotation: number }, newBox: { x: number; y: number; width: number; height: number; rotation: number }) => {
      if (!ctx || !selected) return newBox;
      const v = viewRef.current;
      const m = transformerBoxToMm(newBox, v);
      if (Math.abs(m.width) < 1 || Math.abs(m.height) < 1) return oldBox;
      const { hw, hh } = rotatedHalfExtents(Math.abs(m.width), Math.abs(m.height), m.rotation);
      const aabb = { x: m.cx - hw, y: m.cy - hh, width: hw * 2, height: hh * 2 };
      return rectContains(allowedBoxFor(selected.type, ctx), aabb, 0.05) ? newBox : oldBox;
    },
    [ctx, selected],
  );

  // ---- pan (drag empty space) / click to deselect ----
  const onStagePointerDown = (e: Konva.KonvaEventObject<PointerEvent>) => {
    const target = e.target;
    const empty = target === target.getStage() || target.name() === 'paper';
    if (!empty) return;
    const start = { x: e.evt.clientX, y: e.evt.clientY };
    const startPan = { ...pan };
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      setPan({ x: startPan.x + dx, y: startPan.y + dy });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) select(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = e.target.getStage();
    if (e.evt.ctrlKey || e.evt.metaKey) {
      const p = stage?.getPointerPosition() ?? undefined;
      zoomTo(viewRef.current.scale * Math.exp(-e.evt.deltaY * 0.0025), p);
    } else {
      setPan((p) => ({ x: p.x - e.evt.deltaX, y: p.y - e.evt.deltaY }));
    }
  };

  // ---- pinch zoom ----
  const pinch = useRef<{ dist: number; scale: number } | null>(null);
  const onTouchMove = (e: Konva.KonvaEventObject<TouchEvent>) => {
    const t = e.evt.touches;
    if (t.length !== 2) return;
    e.evt.preventDefault();
    const stage = e.target.getStage();
    const rect = stage?.container().getBoundingClientRect();
    const dist = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const centre = { x: (t[0].clientX + t[1].clientX) / 2 - (rect?.left ?? 0), y: (t[0].clientY + t[1].clientY) / 2 - (rect?.top ?? 0) };
    if (!pinch.current) {
      pinch.current = { dist, scale: viewRef.current.scale };
      stage?.find('.design-element').forEach((n) => n.isDragging() && n.stopDrag());
      return;
    }
    zoomTo(pinch.current.scale * (dist / pinch.current.dist), centre);
  };
  const onTouchEnd = () => (pinch.current = null);

  // ---- keyboard zoom ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        zoomTo(viewRef.current.scale * 1.25);
      } else if (e.key === '-') {
        e.preventDefault();
        zoomTo(viewRef.current.scale / 1.25);
      } else if (e.key === '0') {
        e.preventDefault();
        resetView();
      } else if (e.key === '1') {
        e.preventDefault();
        zoomTo(CSS_PX_PER_MM);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomTo, resetView]);

  const step = rulerStep(scale);
  const highlight = selected ? rotatedAabb(selected) : null;
  const pct = Math.round((scale / CSS_PX_PER_MM) * 100);
  const imageAnchors = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

  return (
    <div
      ref={containerRef}
      className={cn('relative h-full w-full touch-none select-none overflow-hidden', className)}
      style={{
        backgroundColor: '#E9E4DA',
        backgroundImage: 'conic-gradient(#E2DCD0 25%, transparent 0 50%, #E2DCD0 0 75%, transparent 0)',
        backgroundSize: '16px 16px',
      }}
    >
      {ctx && size.width > 0 && (
        <Stage width={size.width} height={size.height} onPointerDown={onStagePointerDown} onWheel={onWheel} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
          <Layer>
            <Group x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale}>
              {/* artboard = bleed box filled with the background colour */}
              <Rect name="paper" x={bleed.x} y={bleed.y} width={bleed.width} height={bleed.height} fill={background || '#FFFFFF'} stroke="#C9C0B1" strokeWidth={1} strokeScaleEnabled={false} />
              <Group clipX={bleed.x} clipY={bleed.y} clipWidth={bleed.width} clipHeight={bleed.height}>
                {elements.map((el) => (
                  <CanvasElement
                    key={el.id}
                    el={el}
                    ctx={ctx}
                    viewRef={viewRef}
                    asset={el.artworkFile ? assets[el.artworkFile] : undefined}
                    vars={previewVars}
                    issue={issuesByElement[el.id]}
                    hovered={hovered === el.id && selectedId !== el.id}
                    fontsTick={fontsTick}
                    onSelect={select}
                    onEditText={onEditText}
                    onHover={setHovered}
                    onChange={onChange}
                    getSnapTargets={getSnapTargets}
                    onSnap={onSnap}
                    onDragEnd={onDragEnd}
                    registerNode={registerNode}
                  />
                ))}
              </Group>
              <CanvasGuides ctx={ctx} scale={view.scale} snap={snap} show={showGuides} />
            </Group>
            <Transformer
              ref={trRef}
              rotateEnabled={!selected?.locked}
              resizeEnabled={!selected?.locked}
              enabledAnchors={selected?.type === 'image' && selected.imageFit !== 'stretch' ? imageAnchors : undefined}
              keepRatio={selected?.type === 'image'}
              flipEnabled={false}
              ignoreStroke
              boundBoxFunc={boundBox}
              rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
              rotationSnapTolerance={4}
              borderStroke="#C8642D"
              borderStrokeWidth={1.25}
              anchorStroke="#C8642D"
              anchorFill="#FBF9F5"
              anchorStrokeWidth={1.5}
              anchorSize={isTouch ? 16 : 9}
              anchorCornerRadius={2}
              rotateAnchorOffset={isTouch ? 30 : 22}
              padding={0}
            />
          </Layer>
          <Layer listening={false}>
            <Shape
              sceneFunc={(c) =>
                drawRulers(c._context, { width: size.width, height: size.height, view, major: step.major, minor: step.minor, highlight, trimW: ctx.widthMm, trimH: ctx.heightMm })
              }
            />
          </Layer>
        </Stage>
      )}

      {/* zoom + guide controls */}
      <div className="absolute bottom-3 left-[34px] flex items-center gap-0.5 rounded-lg border bg-card/95 p-1 shadow-card backdrop-blur">
        <button type="button" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-muted" onClick={() => zoomTo(scale / 1.25)} aria-label="Zoom out">
          <Minus className="h-4 w-4" />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="inline-flex h-8 min-w-[64px] items-center justify-center gap-0.5 rounded-md px-1 font-mono text-xs tabular-nums hover:bg-muted" aria-label={`Zoom ${pct}% - choose zoom level`}>
              {pct}%<ChevronUp className="h-3 w-3 text-ink-400" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-48">
            <DropdownMenuItem onSelect={resetView}>
              <Maximize /> Fit to screen <Kbd>{`${MOD} 0`}</Kbd>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {[0.5, 1, 2, 4].map((f) => (
              <DropdownMenuItem key={f} onSelect={() => zoomTo(CSS_PX_PER_MM * f)}>
                <span className="w-4" />
                {f * 100}%{f === 1 && <Kbd>{`${MOD} 1`}</Kbd>}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <button type="button" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-muted" onClick={() => zoomTo(scale * 1.25)} aria-label="Zoom in">
          <Plus className="h-4 w-4" />
        </button>
        <span className="mx-0.5 h-5 w-px bg-border" />
        <button type="button" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-muted" onClick={resetView} aria-label="Fit to screen" title={`Fit to screen (${MOD}+0)`}>
          <Maximize className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={cn('flex h-8 w-8 items-center justify-center rounded-md hover:bg-muted', !showGuides && 'text-ink-400')}
          onClick={() => setShowGuides((g) => !g)}
          aria-label={showGuides ? 'Hide guides' : 'Show guides'}
          title={showGuides ? 'Hide guides' : 'Show guides'}
        >
          {showGuides ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
        </button>
      </div>

      {/* guide legend */}
      {showGuides && (
        <div className="absolute bottom-3 right-3 hidden cursor-help select-none items-center gap-3 rounded-lg border bg-card/95 px-2.5 py-2 font-mono text-[10px] uppercase tracking-wider text-ink-600 shadow-card backdrop-blur sm:flex" aria-label="Guide legend">
          <LegendItem colour={GUIDE_COLOURS.bleed} dashed label="Bleed" title={`Background runs to here (+${ctx?.bleedMm ?? 0} mm), trimmed off`} />
          <LegendItem colour={GUIDE_COLOURS.trim} label="Trim" title="Cut line - finished size" />
          {!!ctx?.safeMm && <LegendItem colour={GUIDE_COLOURS.safe} dashed label="Safe" title={`Keep text inside (${ctx.safeMm} mm from trim)`} />}
        </div>
      )}

      {/* selection readout */}
      {selected && (
        <div className="pointer-events-none absolute left-1/2 top-[30px] hidden -translate-x-1/2 whitespace-nowrap rounded-md border bg-card/95 px-2 py-1 font-mono text-[10px] tabular-nums text-ink-600 shadow-sm md:block">
          X {selected.x.toFixed(1)} · Y {selected.y.toFixed(1)} · {selected.width.toFixed(1)}×{selected.height.toFixed(1)} mm{selected.rotation ? ` · ${selected.rotation.toFixed(0)}°` : ''}
        </div>
      )}
    </div>
  );
}
