import { useEffect, useId, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface QuantityPickerProps {
  value: number;
  onChange: (qty: number) => void;
  min: number;
  max: number;
  step?: number;
  /** quick-pick chips (filtered to the allowed range) */
  quickPicks?: number[];
  label?: string;
  /** optional volume tiers: quick picks that unlock a discount show a "−x%" tag */
  discounts?: { minQty: number; maxQty?: number | null; percent: number }[];
  className?: string;
}

/** Snap to [min,max] and the step grid anchored at min. */
export function clampQty(v: number, min: number, max: number, step = 1) {
  if (!Number.isFinite(v)) return min;
  const snapped = min + Math.round((v - min) / step) * step;
  return Math.min(max, Math.max(min, snapped));
}

/** Sensible quick picks: the minimum plus discount-tier thresholds and the default. */
export function buildQuickPicks(min: number, max: number, step: number, candidates: number[]) {
  const set = new Set<number>([min, ...candidates].map((c) => clampQty(c, min, max, step)));
  return [...set].sort((a, b) => a - b).slice(0, 6);
}

export function QuantityPicker({ value, onChange, min, max, step = 1, quickPicks = [], label = 'Quantity', discounts, className }: QuantityPickerProps) {
  const pctFor = (q: number) => discounts?.find((t) => q >= t.minQty && (t.maxQty == null || q <= t.maxQty))?.percent ?? 0;
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const commit = (raw: string) => {
    const n = clampQty(Number(raw), min, max, step);
    setDraft(String(n));
    if (n !== value) onChange(n);
  };
  const outOfRange = (() => {
    const n = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(n)) return 'Enter a quantity';
    if (n < min) return `Minimum ${min.toLocaleString('en-IN')}`;
    if (n > max) return `Maximum ${max.toLocaleString('en-IN')}`;
    if ((n - min) % step !== 0) return `Steps of ${step}`;
    return null;
  })();

  return (
    <div className={cn('space-y-2.5', className)}>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm font-medium text-ink-700">
          {label}
        </label>
        <span className="font-mono text-[10.5px] uppercase tracking-wider text-ink-400">
          {min.toLocaleString('en-IN')}–{max.toLocaleString('en-IN')}
          {step > 1 ? ` · ×${step}` : ''}
        </span>
      </div>
      <div className="flex h-11 items-stretch overflow-hidden rounded-lg border border-input bg-card focus-within:ring-2 focus-within:ring-ring">
        <button
          type="button"
          className="flex w-11 items-center justify-center border-r border-input text-ink-600 transition hover:bg-muted disabled:opacity-40"
          onClick={() => commit(String(value - step))}
          disabled={value <= min}
          aria-label="Decrease quantity"
        >
          <Minus className="h-4 w-4" />
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={step}
          value={draft}
          aria-invalid={!!outOfRange}
          aria-describedby={outOfRange ? `${id}-err` : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = Number(e.target.value);
            // live-update the quote while typing when the value is already valid
            if (e.target.value !== '' && Number.isInteger(n) && n >= min && n <= max && (n - min) % step === 0) onChange(n);
          }}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
          className="w-full min-w-0 flex-1 bg-transparent text-center font-display text-lg font-semibold tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <button
          type="button"
          className="flex w-11 items-center justify-center border-l border-input text-ink-600 transition hover:bg-muted disabled:opacity-40"
          onClick={() => commit(String(value + step))}
          disabled={value >= max}
          aria-label="Increase quantity"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      {outOfRange && (
        <p id={`${id}-err`} className="text-xs text-destructive">
          {outOfRange}
        </p>
      )}
      {quickPicks.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick quantities">
          {quickPicks.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onChange(q)}
              aria-pressed={q === value}
              className={cn(
                'inline-flex h-9 items-center rounded-full border px-3.5 font-mono text-xs tabular-nums transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 sm:px-3',
                q === value ? 'border-ink bg-ink text-paper' : 'border-ink/15 bg-card text-ink-600 hover:border-ink/40',
              )}
            >
              {q.toLocaleString('en-IN')}
              {pctFor(q) > 0 && (
                <span className={cn('ml-1.5 rounded px-1 text-[10px] font-semibold', q === value ? 'bg-paper/15 text-paper' : 'bg-forest-100 text-forest')}>
                  −{pctFor(q)}%
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default QuantityPicker;
