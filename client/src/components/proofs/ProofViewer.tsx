/**
 * Large watermarked proof preview with zoom (fit / steps up to 400%), drag-to-pan, keyboard shortcuts
 * (+ / - / 0 while focused) and an optional side-by-side compare against another version.
 * Purely presentational - no approval logic lives here.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ExternalLink, ImageOff, Maximize2, Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ProofVersion } from '@/types/api';

const ZOOMS = [1, 1.5, 2, 3, 4];

export function ProofViewer({ version, compareTo, className }: { version: ProofVersion; compareTo?: ProofVersion; className?: string }) {
  const [zoomIdx, setZoomIdx] = useState(0);
  const zoom = ZOOMS[zoomIdx];
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const zoomIdxRef = useRef(zoomIdx);
  zoomIdxRef.current = zoomIdx;

  // Reset zoom whenever the version (or compare mode) changes so nobody approves while zoomed into a corner.
  useEffect(() => setZoomIdx(0), [version._id, compareTo?._id]);

  const setZoom = useCallback((next: number, focal?: { x: number; y: number }) => {
    const el = scroller.current;
    const clamped = Math.max(0, Math.min(ZOOMS.length - 1, next));
    if (!el) return setZoomIdx(clamped);
    const prev = ZOOMS[zoomIdxRef.current];
    const ratio = ZOOMS[clamped] / prev;
    const fx = focal?.x ?? el.clientWidth / 2;
    const fy = focal?.y ?? el.clientHeight / 2;
    const left = (el.scrollLeft + fx) * ratio - fx;
    const top = (el.scrollTop + fy) * ratio - fy;
    setZoomIdx(clamped);
    requestAnimationFrame(() => el.scrollTo({ left, top }));
  }, []);

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (zoom === 1 || e.button !== 0) return;
    const el = scroller.current!;
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false };
    el.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    scroller.current!.scrollTo({ left: d.left - dx, top: d.top - dy });
  }
  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) return;
    // A click (not a drag) toggles between fit and 2x around the pointer.
    const rect = scroller.current!.getBoundingClientRect();
    const focal = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    setZoom(zoom === 1 ? 2 : 0, focal);
  }

  const comparing = !!compareTo;
  const superseded = version.status === 'superseded';

  return (
    <div className={cn('relative', className)}>
      <div
        ref={scroller}
        tabIndex={0}
        role="region"
        aria-label={`Proof preview, version ${version.version}. Zoom ${Math.round(zoom * 100)} percent. Use plus and minus keys to zoom.`}
        onKeyDown={(e) => {
          if (e.key === '+' || e.key === '=') {
            e.preventDefault();
            setZoom(zoomIdx + 1);
          } else if (e.key === '-' || e.key === '_') {
            e.preventDefault();
            setZoom(zoomIdx - 1);
          } else if (e.key === '0') {
            e.preventDefault();
            setZoom(0);
          }
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
        className={cn(
          'relative h-[min(62vh,560px)] min-h-[300px] touch-pan-x touch-pan-y overflow-auto bg-paper-200 grid-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          zoom === 1 ? 'cursor-zoom-in' : 'cursor-grab active:cursor-grabbing',
        )}
      >
        <div
          className={cn('flex h-full items-center justify-center gap-4 p-4 sm:p-8', comparing && 'flex-col sm:flex-row')}
          style={zoom === 1 ? undefined : { width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
        >
          {comparing && compareTo && <Pane version={compareTo} label={`v${compareTo.version} · previous`} muted />}
          <Pane version={version} label={comparing ? `v${version.version} · selected` : undefined} muted={superseded} />
        </div>
      </div>

      <span className="pointer-events-none absolute left-3 top-3 rounded bg-ink/85 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-paper">Watermarked proof · not for print</span>

      <div className="absolute bottom-3 right-3 flex items-center gap-0.5 rounded-lg border bg-card/95 p-0.5 shadow-card backdrop-blur" role="toolbar" aria-label="Zoom controls">
        <ZoomButton label="Zoom out" disabled={zoomIdx === 0} onClick={() => setZoom(zoomIdx - 1)}>
          <Minus />
        </ZoomButton>
        <button
          onClick={() => setZoom(0)}
          className="h-9 min-w-[52px] rounded-md px-1.5 font-mono text-[11px] font-semibold tabular-nums text-ink-600 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Fit to screen"
          title="Fit to screen (0)"
        >
          {zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}
        </button>
        <ZoomButton label="Zoom in" disabled={zoomIdx === ZOOMS.length - 1} onClick={() => setZoom(zoomIdx + 1)}>
          <Plus />
        </ZoomButton>
        {version.previewUrl && (
          <>
            <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />
            <a
              href={version.previewUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-600 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Open full-size preview in a new tab"
              title="Open full size"
            >
              <Maximize2 className="h-4 w-4" />
            </a>
          </>
        )}
      </div>
      {zoom === 1 && (
        <span className="pointer-events-none absolute bottom-4 left-3 hidden font-mono text-[10px] uppercase tracking-wider text-ink-400 sm:block">Click to zoom · drag to pan</span>
      )}
    </div>
  );
}

function Pane({ version, label, muted }: { version: ProofVersion; label?: string; muted?: boolean }) {
  return (
    <figure className="flex h-full min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-2">
      {version.previewUrl ? (
        <img
          src={version.previewUrl}
          alt={`Watermarked proof version ${version.version}`}
          draggable={false}
          className={cn('max-h-full min-h-0 max-w-full select-none rounded object-contain shadow-lift', muted && 'opacity-60 grayscale')}
        />
      ) : (
        <div className="flex flex-col items-center gap-2 text-center text-sm text-ink-400">
          <ImageOff className="h-8 w-8" />
          <span>
            Preview image not available for v{version.version}
            {version.proofPdfUrl ? ' - open the PDF proof instead.' : '.'}
          </span>
          {version.proofPdfUrl && (
            <a href={version.proofPdfUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-copper-700 underline">
              Open PDF <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}
      {label && <figcaption className="rounded bg-ink/85 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-paper">{label}</figcaption>}
    </figure>
  );
}

function ZoomButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-600 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 [&_svg]:h-4 [&_svg]:w-4"
    >
      {children}
    </button>
  );
}
