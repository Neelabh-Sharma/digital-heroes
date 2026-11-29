/**
 * Small admin-only building blocks: KPI deltas, sortable table headers, recharts tooltip,
 * the sticky "unsaved changes" bar and a leave-page guard for dirty forms.
 * (Kept here rather than in components/ui so the shared kit stays untouched.)
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Minus, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn, formatMoney } from '@/lib/utils';

/* ------------------------------------------------------------------ */
/* Numbers                                                             */
/* ------------------------------------------------------------------ */

/** Compact rupee axis labels from paise: ₹950, ₹12.5k, ₹3.2L, ₹1.1Cr. */
export function compactRupees(paise: number) {
  const r = (paise ?? 0) / 100;
  const abs = Math.abs(r);
  if (abs >= 1e7) return `₹${(r / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `₹${(r / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `₹${(r / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}k`;
  return `₹${Math.round(r)}`;
}

export function daysSince(d?: string) {
  if (!d) return undefined;
  return Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86400_000));
}

/** "+12% vs previous 30 days" with an arrow icon - colour is never the only signal. */
export function Delta({ current, previous, label = 'vs prev. 30d', invert, className }: { current?: number; previous?: number; label?: string; invert?: boolean; className?: string }) {
  if (current == null || previous == null) return null;
  let pct: number | null;
  if (previous === 0) pct = current === 0 ? 0 : null;
  else pct = Math.round(((current - previous) / previous) * 100);
  const up = pct == null ? current > 0 : pct > 0;
  const flat = pct === 0;
  const good = flat ? undefined : invert ? !up : up;
  const Icon = flat ? Minus : up ? ArrowUp : ArrowDown;
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap font-mono text-[11px]', className)}>
      <span
        className={cn(
          'inline-flex items-center gap-0.5 rounded px-1 py-px font-semibold',
          good === undefined ? 'bg-muted text-ink-600' : good ? 'bg-forest-100 text-forest' : 'bg-red-100 text-red-700',
        )}
      >
        <Icon className="h-3 w-3" aria-hidden />
        {pct == null ? 'new' : `${pct > 0 ? '+' : ''}${pct}%`}
      </span>
      <span className="opacity-80">{label}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Sorting                                                             */
/* ------------------------------------------------------------------ */

export type SortDir = 'asc' | 'desc';
export interface SortState<K extends string> {
  key: K;
  dir: SortDir;
}

/** Client-side sort of the rows currently loaded. `accessors` map a column key to a comparable value. */
export function useSortedRows<T, K extends string>(rows: T[], accessors: Record<K, (row: T) => string | number | undefined>, initial: SortState<K>) {
  const [sort, setSort] = useState<SortState<K>>(initial);
  const sorted = useMemo(() => {
    const get = accessors[sort.key];
    const factor = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * factor;
      return String(va).localeCompare(String(vb), 'en', { numeric: true, sensitivity: 'base' }) * factor;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const toggle = (key: K) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === initial.key ? initial.dir : 'asc' }));
  return { sorted, sort, toggle };
}

/** Table header cell with a sort button and the matching aria-sort. */
export function SortTH<K extends string>({ label, sortKey, sort, onSort, align = 'left', className }: { label: string; sortKey: K; sort: SortState<K>; onSort: (k: K) => void; align?: 'left' | 'right'; className?: string }) {
  const active = sort.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn('h-10 px-3 align-middle font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground whitespace-nowrap', align === 'right' ? 'text-right' : 'text-left', className)}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn('-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 uppercase tracking-wider transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', active && 'text-ink', align === 'right' && 'flex-row-reverse')}
      >
        {label}
        <Icon className={cn('h-3 w-3', !active && 'opacity-40')} aria-hidden />
      </button>
    </th>
  );
}

/* ------------------------------------------------------------------ */
/* Charts                                                              */
/* ------------------------------------------------------------------ */

interface TooltipEntry {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

/**
 * Recharts tooltip content in the kit's style. `money` lists the dataKeys rendered with formatMoney;
 * `names` maps dataKeys to human labels.
 */
export function ChartTooltip({ active, payload, label, money = [], names = {}, labelKey }: { active?: boolean; payload?: TooltipEntry[]; label?: ReactNode; money?: string[]; names?: Record<string, string>; labelKey?: string }) {
  if (!active || !payload?.length) return null;
  const title = labelKey ? (payload[0]?.payload?.[labelKey] as ReactNode) : label;
  return (
    <div className="min-w-[140px] rounded-lg border bg-card px-3 py-2 text-xs shadow-lift">
      {title != null && <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{title}</div>}
      <ul className="space-y-0.5">
        {payload.map((p) => {
          const key = String(p.dataKey ?? p.name ?? '');
          const v = typeof p.value === 'number' ? p.value : Number(p.value);
          return (
            <li key={key} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-ink-600">
                <span className="h-2 w-2 rounded-full" style={{ background: p.color ?? (p.payload?.fill as string | undefined) ?? 'currentColor' }} />
                {names[key] ?? p.name}
              </span>
              <span className="font-semibold tabular-nums text-ink">{money.includes(key) ? formatMoney(v) : Number.isFinite(v) ? v.toLocaleString('en-IN') : String(p.value)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export const AXIS_TICK = { fontSize: 11, fill: '#6B7385' };
export const CHART_GRID = 'rgba(20,26,38,0.08)';

/** Fixed-height empty state for a chart area (keeps layout stable). */
export function ChartEmpty({ height = 'h-64', children }: { height?: string; children: ReactNode }) {
  return (
    <div className={cn('grid-paper flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-center text-sm text-muted-foreground', height)}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dirty forms                                                         */
/* ------------------------------------------------------------------ */

const LEAVE_MESSAGE = 'You have unsaved changes. Leave this page and discard them?';

/**
 * Warns before leaving with unsaved changes: browser reload/close (beforeunload) and in-app link
 * clicks (capture-phase listener cancels the click so React Router's <Link> does not navigate).
 * The app uses <BrowserRouter>, so `useBlocker` is not available.
 */
export function useUnsavedChangesGuard(dirty: boolean, message = LEAVE_MESSAGE) {
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty, message]);
}

/** Sticky save bar for long forms: dirty indicator, error count, discard + save. */
export function SaveBar({
  dirty,
  saving,
  errorCount = 0,
  onDiscard,
  saveLabel = 'Save changes',
  savedLabel = 'All changes saved',
  className,
}: {
  dirty: boolean;
  saving?: boolean;
  errorCount?: number;
  onDiscard: () => void;
  saveLabel?: string;
  savedLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'sticky bottom-20 z-10 flex flex-wrap items-center justify-end gap-2 rounded-xl border bg-card/95 p-3 shadow-lift backdrop-blur transition-colors lg:bottom-4',
        dirty && 'border-copper/50',
        className,
      )}
      role="region"
      aria-label="Save changes"
    >
      <span className="mr-auto flex items-center gap-2 text-xs" aria-live="polite">
        {errorCount > 0 ? (
          <>
            <span className="h-2 w-2 rounded-full bg-destructive" aria-hidden />
            <span className="font-medium text-destructive">
              {errorCount} field{errorCount === 1 ? '' : 's'} need{errorCount === 1 ? 's' : ''} attention
            </span>
          </>
        ) : dirty ? (
          <>
            <span className="h-2 w-2 animate-pulse rounded-full bg-copper" aria-hidden />
            <span className="font-medium text-ink">Unsaved changes</span>
          </>
        ) : (
          <>
            <span className="h-2 w-2 rounded-full bg-forest" aria-hidden />
            <span className="text-muted-foreground">{savedLabel}</span>
          </>
        )}
      </span>
      <Button type="button" variant="outline" disabled={!dirty || saving} onClick={onDiscard}>
        Discard
      </Button>
      <Button type="submit" loading={saving} disabled={!dirty}>
        <Save /> {saveLabel}
      </Button>
    </div>
  );
}

/** Count leaf errors in a react-hook-form errors object. */
export function countErrors(errors: unknown): number {
  if (!errors || typeof errors !== 'object') return 0;
  const e = errors as Record<string, unknown>;
  if (typeof e.message === 'string' && 'type' in e) return 1;
  return Object.values(e).reduce<number>((n, v) => n + countErrors(v), 0);
}

/** Scroll the first invalid field into view and focus it (after a failed submit). */
export function focusFirstInvalid(root: ParentNode = document) {
  requestAnimationFrame(() => {
    const el = root.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
  });
}
