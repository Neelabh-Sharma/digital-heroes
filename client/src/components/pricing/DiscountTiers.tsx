import { ArrowUpRight, TrendingDown } from 'lucide-react';
import type { DiscountTier, PriceQuote } from '@/types/api';
import { cn } from '@/lib/utils';

const inTier = (t: DiscountTier, q: number) => q >= t.minQty && (t.maxQty == null || q <= t.maxQty);
const range = (t: DiscountTier) => (t.maxQty == null ? `${t.minQty.toLocaleString('en-IN')}+` : `${t.minQty.toLocaleString('en-IN')}–${t.maxQty.toLocaleString('en-IN')}`);

/** Volume tiers as tappable rows; picking a tier jumps the quantity to its minimum. */
export function DiscountTiers({ tiers, quantity, onPick, maxQty, className }: { tiers: DiscountTier[]; quantity: number; onPick?: (qty: number) => void; maxQty?: number; className?: string }) {
  if (!tiers.length) return null;
  const sorted = [...tiers].sort((a, b) => a.minQty - b.minQty);
  return (
    <div className={cn('overflow-hidden rounded-lg border border-ink/10', className)}>
      <div className="flex items-center justify-between bg-paper-200/60 px-3 py-2">
        <span className="eyebrow">Volume pricing</span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-ink-400">qty · discount</span>
      </div>
      <ul role="list">
        {sorted.map((t) => {
          const active = inTier(t, quantity);
          const disabled = maxQty != null && t.minQty > maxQty;
          return (
            <li key={t.minQty} className="border-t border-ink/10 first:border-t-0">
              <button
                type="button"
                disabled={!onPick || disabled}
                onClick={() => onPick?.(t.minQty)}
                aria-current={active ? 'true' : undefined}
                className={cn(
                  'flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default',
                  active ? 'bg-forest text-paper' : 'hover:bg-paper-200/50 disabled:opacity-50',
                )}
              >
                <span className="font-mono tabular-nums">{range(t)}</span>
                <span className={cn('flex items-center gap-1.5 font-semibold tabular-nums', !active && (t.percent > 0 ? 'text-forest' : 'text-ink-400'))}>
                  {t.percent > 0 ? `${t.percent}% off` : 'List price'}
                  {active && <span className="font-mono text-[10px] font-normal uppercase tracking-wider text-paper/70">current</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** "Add N more for X% off" - from the server quote's nextTier. */
export function DiscountNudge({ quote, onApply, className, maxQty }: { quote?: PriceQuote; onApply?: (qty: number) => void; className?: string; maxQty?: number }) {
  const next = quote?.discount.nextTier;
  if (!quote || !next || next.unitsAway <= 0) {
    if (quote && quote.discount.percent > 0)
      return (
        <p className={cn('flex items-center gap-2 text-sm text-forest', className)}>
          <TrendingDown className="h-4 w-4" /> You&apos;re saving {quote.discount.percent}% at this quantity.
        </p>
      );
    return null;
  }
  const target = quote.quantity + next.unitsAway;
  if (maxQty != null && target > maxQty) return null;
  return (
    <button
      type="button"
      onClick={() => onApply?.(target)}
      className={cn(
        'group flex w-full items-center justify-between gap-3 rounded-lg border border-dashed border-forest/40 bg-forest-100/60 px-3 py-2.5 text-left text-sm text-forest transition hover:border-forest hover:bg-forest-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      <span>
        Add <strong className="tabular-nums">{next.unitsAway.toLocaleString('en-IN')}</strong> more for <strong>{next.percent}% off</strong>
        {quote.discount.percent > 0 && <span className="text-forest/70"> (now {quote.discount.percent}%)</span>}
      </span>
      <span className="flex shrink-0 items-center gap-1 font-mono text-[10.5px] uppercase tracking-wider">
        Set {target.toLocaleString('en-IN')} <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </span>
    </button>
  );
}

export default DiscountTiers;
