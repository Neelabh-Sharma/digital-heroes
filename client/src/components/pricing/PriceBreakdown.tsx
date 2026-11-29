/**
 * Server-quote presentation (reusable: product configurator, cart, designer).
 * Renders only what POST /pricing/quote returned - no client-side arithmetic beyond display.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import type { PriceQuote } from '@/types/api';
import { cn, formatMoney } from '@/lib/utils';
import { Skeleton } from '@/components/ui/card';

export interface PriceBreakdownProps {
  quote?: PriceQuote;
  loading?: boolean;
  /** hides the itemised lines (headline numbers only) */
  compact?: boolean;
  /** dark variant for ink backgrounds */
  dark?: boolean;
  className?: string;
}

/** Animated money value - re-keys on change so the number "ticks" in. */
export function Money({ value, currency, className }: { value: number; currency?: string; className?: string }) {
  const reduce = useReducedMotion();
  if (reduce) return <span className={cn('inline-flex tabular-nums', className)}>{formatMoney(value, currency)}</span>;
  return (
    <span className={cn('relative inline-flex overflow-hidden tabular-nums', className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={value} initial={{ y: '45%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '-45%', opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }}>
          {formatMoney(value, currency)}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function PriceBreakdown({ quote, loading, compact, dark, className }: PriceBreakdownProps) {
  const muted = dark ? 'text-paper/60' : 'text-ink-400';
  const strong = dark ? 'text-paper' : 'text-ink';
  if (!quote) {
    return (
      <div className={cn('space-y-3', className)} aria-busy={loading}>
        <Skeleton className={cn('h-4 w-24', dark && 'bg-paper/10')} />
        <Skeleton className={cn('h-10 w-40', dark && 'bg-paper/10')} />
        {!compact && <Skeleton className={cn('h-24 w-full', dark && 'bg-paper/10')} />}
      </div>
    );
  }
  const cur = quote.currency;
  return (
    <div className={cn('relative', className)} aria-live="polite" aria-busy={loading}>
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className={cn('font-mono text-[10.5px] uppercase tracking-[0.16em]', muted)}>Total · incl. {quote.tax.label}</div>
          <Money value={quote.total} currency={cur} className={cn('font-display text-[2.1rem] font-bold leading-tight', strong)} />
        </div>
        <div className="text-right">
          <div className={cn('font-mono text-[10.5px] uppercase tracking-[0.16em]', muted)}>Per unit</div>
          <Money value={quote.unitPriceInclTax} currency={cur} className={cn('font-display text-lg font-semibold', strong)} />
          <div className={cn('text-[11px]', muted)}>{formatMoney(quote.unitPrice, cur)} ex. tax</div>
        </div>
      </div>
      {loading && (
        <span className={cn('absolute -top-1 right-0 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider', muted)}>
          <Loader2 className="h-3 w-3 animate-spin" /> updating
        </span>
      )}

      {!compact && (
        <dl className={cn('mt-4 space-y-1.5 border-t pt-4 text-sm', dark ? 'border-paper/15' : 'border-ink/10')}>
          {quote.lines.map((l, i) => (
            <Row key={`${l.label}-${i}`} label={l.label} value={formatMoney(l.amount, cur)} dark={dark} />
          ))}
          <Row label="Subtotal" value={formatMoney(quote.subtotal, cur)} dark={dark} strong />
          {quote.discount.amount > 0 && (
            <Row label={`Volume discount (${quote.discount.percent}%)`} value={`− ${formatMoney(quote.discount.amount, cur)}`} dark={dark} accent />
          )}
          <Row label="Net" value={formatMoney(quote.net, cur)} dark={dark} />
          <Row label={`${quote.tax.label} (${Math.round(quote.tax.rate * 1000) / 10}%)`} value={formatMoney(quote.tax.amount, cur)} dark={dark} />
          <Row label="Total" value={formatMoney(quote.total, cur)} dark={dark} strong />
        </dl>
      )}
    </div>
  );
}

function Row({ label, value, dark, strong, accent }: { label: string; value: string; dark?: boolean; strong?: boolean; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={cn('min-w-0', dark ? 'text-paper/70' : 'text-ink-600', strong && (dark ? 'font-semibold text-paper' : 'font-semibold text-ink'))}>{label}</dt>
      <dd className={cn('shrink-0 tabular-nums', strong && 'font-semibold', accent ? 'text-forest-500' : dark ? 'text-paper' : 'text-ink', accent && !dark && 'text-forest')}>{value}</dd>
    </div>
  );
}

export default PriceBreakdown;
