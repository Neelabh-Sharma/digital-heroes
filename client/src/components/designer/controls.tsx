/**
 * Compact, precise inspector controls (mono numerics with units, colour + brand swatches,
 * segmented buttons) used by the designer panels.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { BRAND_SWATCHES } from '@/utils/designElements';

export function Section({ title, children, actions, className }: { title: string; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={cn('border-b px-4 py-3.5 last:border-b-0', className)}>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-400">{title}</h3>
        {actions}
      </div>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

export function Row({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <span className="w-20 shrink-0 text-xs text-ink-600">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">{children}</div>
    </div>
  );
}

/**
 * Numeric input that keeps a local draft while typing and commits on blur / Enter
 * (so intermediate values like "1." never get clamped mid-typing). Arrow keys step.
 */
export function NumberField({
  value,
  onChange,
  unit,
  step = 0.5,
  min,
  max,
  precision = 1,
  label,
  disabled,
  className,
}: {
  value: number | undefined;
  onChange: (v: number) => void;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  precision?: number;
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  const fmt = (v: number | undefined) => (v == null || Number.isNaN(v) ? '' : String(Math.round(v * 10 ** precision) / 10 ** precision));
  const [draft, setDraft] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused]);

  const commit = (raw: string) => {
    const n = Number(raw.replace(',', '.'));
    if (raw.trim() === '' || !Number.isFinite(n)) {
      setDraft(fmt(value));
      return;
    }
    let v = n;
    if (min != null) v = Math.max(min, v);
    if (max != null) v = Math.min(max, v);
    onChange(v);
    setDraft(fmt(v));
  };

  return (
    <label className={cn('relative flex h-8 min-w-0 flex-1 items-center rounded-md border border-input bg-card focus-within:ring-2 focus-within:ring-ring', disabled && 'opacity-50', className)}>
      {label && <span className="pl-2 font-mono text-[10px] font-semibold uppercase text-ink-400">{label}</span>}
      <input
        inputMode="decimal"
        disabled={disabled}
        value={draft}
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          setFocused(false);
          commit(e.target.value);
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const cur = Number(draft) || 0;
            const next = cur + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            commit(String(next));
          }
        }}
        className="h-full w-full min-w-0 bg-transparent px-2 font-mono text-xs tabular-nums outline-none"
        aria-label={label}
      />
      {unit && <span className="pointer-events-none pr-2 font-mono text-[10px] text-ink-400">{unit}</span>}
    </label>
  );
}

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function ColorField({ value, onChange, allowNone, label }: { value: string | undefined; onChange: (v: string) => void; allowNone?: boolean; label?: string }) {
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => setDraft(value ?? ''), [value]);
  const none = !value || value === 'transparent';
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <label className="relative h-8 w-8 shrink-0 cursor-pointer overflow-hidden rounded-md border border-input" title={label ?? 'Pick colour'}>
          <span className="absolute inset-0" style={{ background: none ? 'repeating-linear-gradient(45deg,#fff 0 4px,#eee 4px 8px)' : value }} />
          <input type="color" value={none ? '#ffffff' : value!.length === 4 ? `#${value![1]}${value![1]}${value![2]}${value![2]}${value![3]}${value![3]}` : value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 cursor-pointer opacity-0" aria-label={label ?? 'Colour'} />
        </label>
        <input
          value={none ? '' : draft}
          placeholder={allowNone ? 'None' : '#000000'}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => (HEX_RE.test(draft) ? onChange(draft.toUpperCase()) : setDraft(value ?? ''))}
          onKeyDown={(e) => e.key === 'Enter' && HEX_RE.test(draft) && onChange(draft.toUpperCase())}
          className="h-8 w-full min-w-0 rounded-md border border-input bg-card px-2 font-mono text-xs uppercase outline-none focus:ring-2 focus:ring-ring"
          aria-label={`${label ?? 'Colour'} hex`}
        />
        {allowNone && (
          <button type="button" onClick={() => onChange('transparent')} className={cn('h-8 shrink-0 rounded-md border px-2 text-[11px]', none ? 'border-copper text-copper-700' : 'border-input text-ink-600 hover:bg-muted')}>
            None
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1">
        {BRAND_SWATCHES.map((s) => (
          <button
            key={s.value}
            type="button"
            title={s.name}
            aria-label={s.name}
            onClick={() => onChange(s.value)}
            className={cn('h-5 w-5 rounded-full border border-ink/15 transition-transform hover:scale-110', value?.toUpperCase() === s.value && 'ring-2 ring-copper ring-offset-1')}
            style={{ background: s.value }}
          />
        ))}
      </div>
    </div>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, className }: { value: T | undefined; options: { value: T; label: ReactNode; title?: string; disabled?: boolean }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cn('inline-flex h-8 w-full items-center gap-0.5 rounded-md bg-muted p-0.5', className)} role="radiogroup">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex h-full flex-1 items-center justify-center rounded px-1.5 text-xs font-medium text-ink-600 transition-colors disabled:opacity-40 [&_svg]:h-3.5 [&_svg]:w-3.5',
            value === o.value ? 'bg-card text-ink shadow-sm' : 'hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function IconButton({ label, onClick, children, disabled, active, className }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean; active?: boolean; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-600 transition-colors hover:bg-muted hover:text-ink disabled:pointer-events-none disabled:opacity-35 [&_svg]:h-4 [&_svg]:w-4',
        active && 'bg-copper-100 text-copper-700',
        className,
      )}
    >
      {children}
    </button>
  );
}
