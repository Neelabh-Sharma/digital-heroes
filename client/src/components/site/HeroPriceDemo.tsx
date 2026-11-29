import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Loader2 } from 'lucide-react';
import { useProducts } from '@/hooks/useCatalog';
import { useQuote } from '@/hooks/useQuote';
import { Money } from '@/components/pricing/PriceBreakdown';
import { Slider } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { cn, formatMoney } from '@/lib/utils';

const QTY_STOPS = [25, 50, 100, 250, 500, 1000, 2500];

/**
 * Hero "job ticket": a real server quote for die-cut stickers, driven by a size chip and a
 * quantity slider. Uses the same POST /pricing/quote endpoint as the full configurator.
 */
export function HeroPriceDemo({ className }: { className?: string }) {
  const { data: products, isError } = useProducts();
  const product = useMemo(() => products?.find((p) => p.slug === 'custom-vinyl-stickers') ?? products?.[0], [products]);
  const sizes = useMemo(() => {
    if (!product) return [];
    const presets = product.dimensions.presets.slice(0, 3);
    return presets.length ? presets : [{ label: 'Default', widthMm: product.dimensions.defaultWidthMm, heightMm: product.dimensions.defaultHeightMm }];
  }, [product]);
  const [sizeIdx, setSizeIdx] = useState(0);
  const [stop, setStop] = useState(2);

  const stops = useMemo(() => (product ? QTY_STOPS.filter((q) => q >= product.quantity.min && q <= product.quantity.max) : QTY_STOPS), [product]);
  const qty = stops[Math.min(stop, stops.length - 1)] ?? 100;
  const size = sizes[sizeIdx] ?? sizes[0];
  const request =
    product && size
      ? { productId: product._id, widthMm: size.widthMm, heightMm: size.heightMm, quantity: qty, materialId: product.materials[0]?._id, finishId: product.finishes[0]?._id }
      : null;
  const { quote, isUpdating, error } = useQuote(request, { debounceMs: 150 });

  return (
    <div className={cn('relative overflow-hidden rounded-2xl border border-ink/10 bg-card shadow-lift', className)}>
      <div className="grid-paper-dark flex items-center justify-between bg-ink px-5 py-3 text-paper">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-paper/70">Job ticket · live</span>
        <span className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-paper/60">
          {isUpdating ? <Loader2 className="h-3 w-3 animate-spin" /> : <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
          pricing engine
        </span>
      </div>
      <div className="space-y-5 p-5">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-copper-700">{product?.category?.name ?? 'Labels & Stickers'}</div>
          <div className="font-display text-lg font-semibold text-ink">{product?.name ?? 'Custom vinyl stickers'}</div>
        </div>

        {isError ? (
          <p className="rounded-lg bg-paper-200/60 p-3 text-sm text-ink-600">Live pricing is offline right now - the full configurator will quote once the pricing service is reachable.</p>
        ) : !product ? (
          <div className="space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-12 w-1/2" />
          </div>
        ) : (
          <>
            <div role="radiogroup" aria-label="Sticker size" className="grid grid-cols-3 gap-2">
              {sizes.map((s, i) => (
                <button
                  key={`${s.label}-${i}`}
                  type="button"
                  role="radio"
                  aria-checked={i === sizeIdx}
                  onClick={() => setSizeIdx(i)}
                  className={cn(
                    'rounded-lg border px-2 py-2 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    i === sizeIdx ? 'border-ink bg-ink text-paper' : 'border-ink/15 hover:border-ink/40',
                  )}
                >
                  <span className="block truncate text-xs font-semibold">{s.label}</span>
                  <span className={cn('block font-mono text-[10px]', i === sizeIdx ? 'text-paper/60' : 'text-ink-400')}>
                    {s.widthMm}×{s.heightMm}
                  </span>
                </button>
              ))}
            </div>
            <div>
              <div className="mb-1 flex items-baseline justify-between">
                <span id="demo-qty" className="text-sm font-medium text-ink-700">
                  Quantity
                </span>
                <span className="font-display text-lg font-bold tabular-nums text-ink">{qty.toLocaleString('en-IN')}</span>
              </div>
              <Slider aria-labelledby="demo-qty" min={0} max={stops.length - 1} step={1} value={[Math.min(stop, stops.length - 1)]} onValueChange={([v]) => setStop(v ?? 0)} />
              <div className="mt-1 flex justify-between font-mono text-[9.5px] text-ink-400" aria-hidden>
                {stops.map((s) => (
                  <span key={s}>{s >= 1000 ? `${s / 1000}k` : s}</span>
                ))}
              </div>
            </div>
            <div className="flex items-end justify-between gap-3 border-t border-dashed border-ink/15 pt-4" aria-live="polite">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">Total incl. GST</div>
                <div className={cn('font-display text-3xl font-bold text-ink', isUpdating && 'opacity-70')}>{quote ? <Money value={quote.total} currency={quote.currency} /> : error ? '—' : <Skeleton className="h-9 w-32" />}</div>
              </div>
              <div className="text-right">
                {quote && (
                  <>
                    <div className="text-sm font-semibold tabular-nums text-ink">{formatMoney(quote.unitPriceInclTax, quote.currency)}/unit</div>
                    {quote.discount.percent > 0 ? (
                      <div className="font-mono text-[10.5px] uppercase tracking-wider text-forest">−{quote.discount.percent}% volume</div>
                    ) : quote.discount.nextTier ? (
                      <div className="font-mono text-[10.5px] uppercase tracking-wider text-ink-400">
                        +{quote.discount.nextTier.unitsAway} for {quote.discount.nextTier.percent}% off
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
            {error && <p className="text-xs text-destructive">{error.message}</p>}
            <Button asChild variant="dark" className="w-full">
              <Link to={`/p/${product.slug}?w=${size?.widthMm}&h=${size?.heightMm}&qty=${qty}`}>
                Configure this job <ArrowRight />
              </Link>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
