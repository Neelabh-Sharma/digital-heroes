import { useRef, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import type { Material } from '@/types/api';
import { cn } from '@/lib/utils';

export interface MaterialSwatchesProps {
  label: string;
  items: Material[];
  value?: string;
  onChange: (id: string) => void;
  className?: string;
}

/** Visual radio group of substrates / finishes (arrow-key navigable). */
export function MaterialSwatches({ label, items, value, onChange, className }: MaterialSwatchesProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  if (!items.length) return null;
  const selected = items.find((m) => m._id === value);

  const onKey = (e: KeyboardEvent, i: number) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const next = (i + dir + items.length) % items.length;
    onChange(items[next]!._id);
    refs.current[next]?.focus();
  };

  return (
    <div className={cn('space-y-2.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-ink-700" id={`sw-${label}`}>
          {label}
        </span>
        {selected && <span className="truncate font-mono text-[10.5px] uppercase tracking-wider text-ink-400">{selected.name}</span>}
      </div>
      <div role="radiogroup" aria-labelledby={`sw-${label}`} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map((m, i) => {
          const active = m._id === value;
          return (
            <button
              key={m._id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active || (!value && i === 0) ? 0 : -1}
              onClick={() => onChange(m._id)}
              onKeyDown={(e) => onKey(e, i)}
              title={m.description}
              className={cn(
                'group relative flex items-center gap-2.5 rounded-lg border p-2 pr-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'border-ink bg-card shadow-sm ring-1 ring-ink' : 'border-ink/10 bg-card/60 hover:border-ink/35 hover:bg-card',
              )}
            >
              <span
                className="relative h-9 w-9 shrink-0 overflow-hidden rounded-md border border-ink/10 shadow-[inset_0_1px_2px_rgba(0,0,0,.12)]"
                style={{ background: m.swatch || '#e7e2d8' }}
                aria-hidden
              >
                {/* subtle sheen so swatches read as physical stock */}
                <span className="absolute inset-0 bg-gradient-to-br from-white/45 via-transparent to-black/10" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold leading-tight text-ink">{m.name}</span>
                <span className="block truncate font-mono text-[10px] text-ink-400">{m.thicknessMm ? `${m.thicknessMm} mm` : m.kind === 'finish' ? 'finish' : 'stock'}</span>
              </span>
              {active && (
                <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-copper text-paper">
                  <Check className="h-2.5 w-2.5" strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {selected?.description && <p className="text-xs leading-relaxed text-muted-foreground">{selected.description}</p>}
    </div>
  );
}

export default MaterialSwatches;
