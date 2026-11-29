import { useId, type ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { ProductAttribute } from '@/types/api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/misc';
import { cn, formatMoney } from '@/lib/utils';

export type AttributeValue = string | number | boolean;

const NONE = '__none__';

/** Initial value for an attribute (server default, else a sensible empty value). */
export function defaultAttributeValue(a: ProductAttribute): AttributeValue | undefined {
  const dv = a.defaultValue;
  if (typeof dv === 'string' || typeof dv === 'number' || typeof dv === 'boolean') return dv;
  switch (a.type) {
    case 'select':
      return a.required ? a.options[0]?.value : undefined;
    case 'boolean':
      return false;
    case 'number':
      return a.numberConfig?.min ?? 0;
    case 'text':
      return undefined;
  }
}

/** Price hint for an option, shown next to its label (informational; the quote is authoritative). */
function priceHint(o: { pricePerUnit: number; pricePerOrder: number; priceMultiplier: number }) {
  const parts: string[] = [];
  if (o.pricePerUnit > 0) parts.push(`+${formatMoney(o.pricePerUnit)}/unit`);
  if (o.pricePerOrder > 0) parts.push(`+${formatMoney(o.pricePerOrder)}/order`);
  if (o.priceMultiplier && o.priceMultiplier !== 1) parts.push(`×${o.priceMultiplier}`);
  return parts.join(' ');
}

export interface AttributeFieldProps {
  attribute: ProductAttribute;
  value: AttributeValue | undefined;
  onChange: (value: AttributeValue | undefined) => void;
  error?: string;
  className?: string;
}

export function AttributeField({ attribute: a, value, onChange, error, className }: AttributeFieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-err` : a.helpText ? `${id}-help` : undefined;
  const label = (
    <span className="flex items-baseline justify-between gap-2">
      <span className="text-sm font-medium text-ink-700">
        {a.label}
        {a.required && <span className="text-copper-700"> *</span>}
      </span>
      {a.type === 'text' && a.textConfig?.maxLength ? (
        <span className="font-mono text-[10px] text-ink-400">
          {String(value ?? '').length}/{a.textConfig.maxLength}
        </span>
      ) : null}
    </span>
  );

  let control: ReactNode;
  if (a.type === 'select') {
    const useChips = a.options.length <= 4;
    if (useChips) {
      control = (
        <div role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={describedBy} className="flex flex-wrap gap-2">
          {!a.required && (
            <Chip active={value === undefined || value === ''} onClick={() => onChange(undefined)} label="None" />
          )}
          {a.options.map((o) => (
            <Chip key={o.value} active={value === o.value} onClick={() => onChange(o.value)} label={o.label} hint={priceHint(o)} />
          ))}
        </div>
      );
    } else {
      control = (
        <Select value={value === undefined || value === '' ? NONE : String(value)} onValueChange={(v) => onChange(v === NONE ? undefined : v)}>
          <SelectTrigger id={id} aria-describedby={describedBy} aria-invalid={!!error}>
            <SelectValue placeholder="Choose…" />
          </SelectTrigger>
          <SelectContent>
            {!a.required && <SelectItem value={NONE}>None</SelectItem>}
            {a.options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
                {priceHint(o) && <span className="ml-2 font-mono text-[10.5px] text-ink-400">{priceHint(o)}</span>}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
  } else if (a.type === 'boolean') {
    const hint = a.booleanPrice ? priceHint({ ...a.booleanPrice, priceMultiplier: 1 }) : '';
    control = (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-ink/10 bg-card px-3 py-2.5">
        <span className="text-xs text-ink-600">{hint ? `Adds ${hint}` : 'Included at no extra cost'}</span>
        <Switch id={id} checked={!!value} onCheckedChange={(c) => onChange(c)} aria-describedby={describedBy} />
      </div>
    );
  } else if (a.type === 'number') {
    const min = a.numberConfig?.min ?? 0;
    const max = a.numberConfig?.max ?? 999;
    const n = typeof value === 'number' ? value : Number(value ?? min);
    const set = (v: number) => onChange(Math.min(max, Math.max(min, Math.round(v))));
    control = (
      <div className="flex h-10 w-40 items-stretch overflow-hidden rounded-lg border border-input bg-card focus-within:ring-2 focus-within:ring-ring">
        <button type="button" className="flex w-10 items-center justify-center border-r border-input hover:bg-muted disabled:opacity-40" onClick={() => set(n - 1)} disabled={n <= min} aria-label={`Decrease ${a.label}`}>
          <Minus className="h-3.5 w-3.5" />
        </button>
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          value={Number.isFinite(n) ? n : ''}
          aria-describedby={describedBy}
          aria-invalid={!!error}
          onChange={(e) => set(Number(e.target.value))}
          className="w-full min-w-0 bg-transparent text-center font-mono text-sm tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        />
        <button type="button" className="flex w-10 items-center justify-center border-l border-input hover:bg-muted disabled:opacity-40" onClick={() => set(n + 1)} disabled={n >= max} aria-label={`Increase ${a.label}`}>
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  } else {
    control = (
      <input
        id={id}
        type="text"
        maxLength={a.textConfig?.maxLength ?? 120}
        value={String(value ?? '')}
        aria-describedby={describedBy}
        aria-invalid={!!error}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
        className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive"
        placeholder={a.helpText ?? ''}
      />
    );
  }

  return (
    <div className={cn('space-y-2', className)}>
      {a.type === 'select' && a.options.length <= 4 ? <div id={`${id}-label`}>{label}</div> : <label htmlFor={id} className="block">{label}</label>}
      {control}
      {error ? (
        <p id={`${id}-err`} className="text-xs text-destructive">
          {error}
        </p>
      ) : a.helpText && a.type !== 'text' ? (
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          {a.helpText}
        </p>
      ) : null}
    </div>
  );
}

function Chip({ active, onClick, label, hint }: { active: boolean; onClick: () => void; label: string; hint?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        'rounded-lg border px-3 py-1.5 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active ? 'border-ink bg-ink text-paper' : 'border-ink/15 bg-card text-ink hover:border-ink/40',
      )}
    >
      <span className="font-medium">{label}</span>
      {hint && <span className={cn('ml-1.5 font-mono text-[10px]', active ? 'text-paper/65' : 'text-ink-400')}>{hint}</span>}
    </button>
  );
}

export default AttributeField;
