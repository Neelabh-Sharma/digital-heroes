import { useEffect, useId, useState } from 'react';
import { RectangleHorizontal, RectangleVertical, ArrowLeftRight } from 'lucide-react';
import type { Product } from '@/types/api';
import { cn } from '@/lib/utils';

type Dimensions = Product['dimensions'];

/** Client-side size check (mirrors the server rule; the server stays authoritative). */
export function validateSize(d: Dimensions, w: number, h: number): { width?: string; height?: string } {
  const out: { width?: string; height?: string } = {};
  if (!Number.isFinite(w)) out.width = 'Enter a width';
  else if (w < d.minWidthMm || w > d.maxWidthMm) out.width = `Width ${d.minWidthMm}–${d.maxWidthMm} mm`;
  if (!Number.isFinite(h)) out.height = 'Enter a height';
  else if (h < d.minHeightMm || h > d.maxHeightMm) out.height = `Height ${d.minHeightMm}–${d.maxHeightMm} mm`;
  return out;
}

export const canRotate = (d: Dimensions, w: number, h: number) => w !== h && Object.keys(validateSize(d, h, w)).length === 0;

const snap = (v: number, step: number) => Math.round(v / step) * step;
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export interface SizePickerProps {
  dimensions: Dimensions;
  width: number;
  height: number;
  onChange: (width: number, height: number) => void;
  className?: string;
}

export function SizePicker({ dimensions: d, width, height, onChange, className }: SizePickerProps) {
  const id = useId();
  const presets = d.presets ?? [];
  const matchIdx = presets.findIndex((p) => (p.widthMm === width && p.heightMm === height) || (p.widthMm === height && p.heightMm === width));
  const [custom, setCustom] = useState(presets.length === 0 || matchIdx === -1);
  const [wDraft, setWDraft] = useState(fmt(width));
  const [hDraft, setHDraft] = useState(fmt(height));
  // resync drafts when the value changes from outside (preset, rotate) - not while typing an equal number
  useEffect(() => setWDraft((cur) => (Number(cur) === width && cur !== '' ? cur : Number.isFinite(width) ? fmt(width) : '')), [width]);
  useEffect(() => setHDraft((cur) => (Number(cur) === height && cur !== '' ? cur : Number.isFinite(height) ? fmt(height) : '')), [height]);

  const errors = validateSize(d, Number(wDraft === '' ? NaN : wDraft), Number(hDraft === '' ? NaN : hDraft));
  const rotatable = canRotate(d, width, height);
  const landscape = width >= height;

  const commitW = (raw: string) => {
    const n = raw === '' ? NaN : snap(Number(raw), d.stepMm || 1);
    onChange(n, height);
  };
  const commitH = (raw: string) => {
    const n = raw === '' ? NaN : snap(Number(raw), d.stepMm || 1);
    onChange(width, n);
  };

  return (
    <fieldset className={cn('space-y-3', className)}>
      <div className="flex items-baseline justify-between">
        <legend className="text-sm font-medium text-ink-700">Size</legend>
        <span className="font-mono text-[10.5px] uppercase tracking-wider text-ink-400">
          {fmt(width || 0)} × {fmt(height || 0)} mm
        </span>
      </div>

      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Size presets">
        {presets.map((p, i) => {
          const active = !custom && i === matchIdx;
          return (
            <button
              key={`${p.label}-${i}`}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                setCustom(false);
                // keep the current orientation when picking a preset
                const keepPortrait = !landscape && p.widthMm > p.heightMm;
                onChange(keepPortrait ? p.heightMm : p.widthMm, keepPortrait ? p.widthMm : p.heightMm);
              }}
              className={cn(
                'rounded-lg border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'border-ink bg-ink text-paper shadow-sm' : 'border-ink/15 bg-card hover:border-ink/40',
              )}
            >
              <span className="block text-sm font-semibold leading-tight">{p.label}</span>
              <span className={cn('block font-mono text-[10.5px] tabular-nums', active ? 'text-paper/65' : 'text-ink-400')}>
                {fmt(p.widthMm)}×{fmt(p.heightMm)}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          aria-checked={custom}
          onClick={() => setCustom(true)}
          className={cn(
            'rounded-lg border border-dashed px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            custom ? 'border-copper bg-copper-100 text-copper-700' : 'border-ink/25 bg-transparent hover:border-ink/50',
          )}
        >
          <span className="block text-sm font-semibold leading-tight">Custom</span>
          <span className="block font-mono text-[10.5px] opacity-70">your size</span>
        </button>
      </div>

      {custom && (
        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
          <DimInput id={`${id}-w`} label="Width" value={wDraft} min={d.minWidthMm} max={d.maxWidthMm} step={d.stepMm} error={errors.width} onDraft={setWDraft} onCommit={commitW} />
          <span className="pt-8 text-center font-mono text-sm text-ink-400" aria-hidden>
            ×
          </span>
          <DimInput id={`${id}-h`} label="Height" value={hDraft} min={d.minHeightMm} max={d.maxHeightMm} step={d.stepMm} error={errors.height} onDraft={setHDraft} onCommit={commitH} />
        </div>
      )}

      <div className="flex items-center gap-2">
        <div className="flex overflow-hidden rounded-lg border border-ink/15" role="group" aria-label="Orientation">
          {(['landscape', 'portrait'] as const).map((o) => {
            const active = o === 'landscape' ? landscape : !landscape;
            const Icon = o === 'landscape' ? RectangleHorizontal : RectangleVertical;
            return (
              <button
                key={o}
                type="button"
                aria-pressed={active}
                disabled={active || !rotatable}
                onClick={() => onChange(height, width)}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium capitalize transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  active ? 'bg-ink text-paper' : 'bg-card text-ink-600 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50',
                )}
              >
                <Icon className="h-3.5 w-3.5" /> {o}
              </button>
            );
          })}
        </div>
        {width !== height && !rotatable && (
          <span className="flex items-center gap-1 text-[11px] text-ink-400">
            <ArrowLeftRight className="h-3 w-3" /> rotation exceeds size limits
          </span>
        )}
      </div>
    </fieldset>
  );
}

function DimInput({
  id,
  label,
  value,
  min,
  max,
  step,
  error,
  onDraft,
  onCommit,
}: {
  id: string;
  label: string;
  value: string;
  min: number;
  max: number;
  step: number;
  error?: string;
  onDraft: (v: string) => void;
  onCommit: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="flex items-baseline justify-between text-xs font-medium text-ink-600">
        {label}
        <span className="font-mono text-[10px] text-ink-400">
          {min}–{max}
        </span>
      </label>
      <div className="relative">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-err` : undefined}
          onChange={(e) => {
            onDraft(e.target.value);
            const n = Number(e.target.value);
            const onGrid = Math.abs(n / step - Math.round(n / step)) < 1e-6;
            // live-quote while typing only for values that are already valid
            if (e.target.value !== '' && n >= min && n <= max && onGrid) onCommit(e.target.value);
          }}
          onBlur={(e) => onCommit(e.target.value)}
          className="h-10 w-full rounded-lg border border-input bg-card pl-3 pr-10 font-mono text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-ink-400">mm</span>
      </div>
      {error && (
        <p id={`${id}-err`} className="text-[11px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export default SizePicker;
