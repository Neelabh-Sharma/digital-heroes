import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, FileCheck2, Loader2, PenTool, ShieldCheck, ShoppingBag, SlidersHorizontal, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useCart, type CartLine } from '@/store/cart';
import { LineSummary, taxRowLabel, useCartQuotes } from '@/components/product/cartLines';
import { ProductImage } from '@/components/product/ProductCard';
import { SpecLabel } from '@/components/site/Decor';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/PageHeader';
import { cn, formatMoney } from '@/lib/utils';

export default function CartPage() {
  useDocumentTitle('Cart');
  const lines = useCart((s) => s.lines);
  const remove = useCart((s) => s.remove);
  const { lineState, totals, taxLabel, taxRate, anyLoading, anyError } = useCartQuotes(lines);
  const blocked = anyError || anyLoading;

  /** Remove with a 5-second undo that restores the line in its original position. */
  const removeLine = (line: CartLine) => {
    const index = lines.findIndex((l) => l.key === line.key);
    remove(line.key);
    toast(`${line.productName} removed`, {
      duration: 5000,
      action: {
        label: 'Undo',
        onClick: () =>
          useCart.setState((st) => (st.lines.some((l) => l.key === line.key) ? st : { lines: [...st.lines.slice(0, index), line, ...st.lines.slice(index)] })),
      },
    });
  };
  const count = lines.length;
  const units = useMemo(() => lines.reduce((a, l) => a + l.item.quantity, 0), [lines]);

  if (!count) {
    return (
      <div className="container max-w-3xl py-12 sm:py-16">
        <SpecLabel k="Cart" v="0 lines" />
        <h1 className="mt-3 font-display text-3xl font-bold text-ink sm:text-4xl">Your cart is empty</h1>
        <p className="mt-2 text-sm text-ink-600">Configure a product, add artwork with the designer or an upload, and it will appear here.</p>
        <div className="mt-8">
          <EmptyState
            icon={<ShoppingBag className="h-5 w-5" />}
            title="Start a job in three steps"
            action={
              <div className="flex flex-col items-center gap-5">
                <ol className="grid gap-2 text-left text-sm text-ink-700 sm:grid-cols-3 sm:gap-4">
                  {[
                    { icon: SlidersHorizontal, t: 'Configure size, stock & quantity' },
                    { icon: PenTool, t: 'Design online or upload artwork' },
                    { icon: FileCheck2, t: 'Approve your proof before print' },
                  ].map((s, i) => (
                    <li key={s.t} className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-ink font-mono text-[11px] text-paper">{`0${i + 1}`}</span>
                      {s.t}
                    </li>
                  ))}
                </ol>
                <Button asChild size="lg">
                  <Link to="/products">
                    Browse products <ArrowRight />
                  </Link>
                </Button>
              </div>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="container pb-28 pt-10 sm:py-14">
      <SpecLabel k="Cart" v={`${count} line${count === 1 ? '' : 's'} · ${units.toLocaleString('en-IN')} pcs`} />
      <h1 className="mt-3 font-display text-3xl font-bold text-ink sm:text-4xl">Review your jobs</h1>
      <p className="mt-2 text-sm text-ink-600">Prices below were just re-checked with our pricing engine. They’re confirmed again when your order is created.</p>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <ul className="space-y-3" aria-label="Cart lines">
          {lineState.map(({ line, quote, loading, error }) => (
            <li key={line.key} className={cn('rounded-xl border bg-card p-4 shadow-card sm:p-5', error ? 'border-amber-300' : 'border-ink/10')}>
              <div className="flex gap-4">
                <ProductImage src={line.image ?? `/images/products/${line.productSlug}.svg`} alt="" className="h-20 w-20 shrink-0 rounded-lg border border-ink/10 sm:h-24 sm:w-24" />
                <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:justify-between">
                  <LineSummary line={line} />
                  <div className="flex shrink-0 items-end justify-between gap-4 sm:flex-col sm:items-end">
                    <div className="text-left sm:text-right">
                      <div className="font-display text-lg font-bold tabular-nums text-ink">{quote ? formatMoney(quote.total, quote.currency) : '—'}</div>
                      {quote && (
                        <div className="text-[11px] text-ink-400">
                          {formatMoney(quote.unitPriceInclTax, quote.currency)}/unit{quote.discount.percent > 0 && <span className="text-forest"> · −{quote.discount.percent}%</span>}
                        </div>
                      )}
                      {loading && (
                        <div className="mt-0.5 flex items-center gap-1 font-mono text-[10px] uppercase text-ink-400 sm:justify-end">
                          <Loader2 className="h-3 w-3 animate-spin" /> re-pricing
                        </div>
                      )}
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => removeLine(line)} aria-label={`Remove ${line.productName}`} className="h-9 text-ink-400 hover:text-destructive">
                      <Trash2 /> Remove
                    </Button>
                  </div>
                </div>
              </div>
              {error && (
                <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  This configuration can no longer be priced ({error.message}). Remove it and configure the product again.
                </p>
              )}
            </li>
          ))}
        </ul>

        <aside aria-label="Order summary">
          <div className="sticky top-20 overflow-hidden rounded-xl border border-ink/10 bg-card shadow-card">
            <div className="grid-paper-dark bg-ink px-5 py-3 font-mono text-[10.5px] uppercase tracking-[0.18em] text-paper/70">Summary</div>
            <dl className="space-y-2 p-5 text-sm">
              <Row k="Subtotal" v={formatMoney(totals.subtotal, totals.currency)} />
              {totals.discount > 0 && <Row k="Volume discounts" v={`− ${formatMoney(totals.discount, totals.currency)}`} accent />}
              <Row k="Net (ex. tax)" v={formatMoney(totals.total - totals.tax, totals.currency)} />
              <Row k={taxRowLabel(taxLabel, taxRate)} v={formatMoney(totals.tax, totals.currency)} />
              <div className="border-t border-dashed border-ink/15 pt-3">
                <Row k="Total incl. tax" v={formatMoney(totals.total, totals.currency)} strong />
              </div>
            </dl>
            <div className="space-y-3 px-5 pb-5">
              <CheckoutButton blocked={blocked} loading={anyLoading} className="w-full" />
              {anyError && <p className="text-center text-xs text-amber-800">Remove lines that can’t be priced to continue.</p>}
              <p className="flex items-start gap-2 text-xs text-ink-600">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest" /> You’ll approve a proof for every line before production starts.
              </p>
              <Link to="/products" className="block text-center text-sm font-medium text-copper-700 hover:underline">
                Continue shopping
              </Link>
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile: total + checkout always within thumb reach */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/10 bg-paper/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 shadow-[0_-8px_24px_-16px_rgba(20,26,38,.35)] backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">
              {count} line{count === 1 ? '' : 's'} · incl. {taxLabel}
            </div>
            <div className="font-display text-xl font-bold tabular-nums text-ink">{formatMoney(totals.total, totals.currency)}</div>
          </div>
          <CheckoutButton blocked={blocked} loading={anyLoading} className="h-11 shrink-0 px-5" />
        </div>
      </div>
    </div>
  );
}

function CheckoutButton({ blocked, loading, className }: { blocked: boolean; loading: boolean; className?: string }) {
  return (
    <Button asChild size="lg" className={cn(className, blocked && 'pointer-events-none opacity-50')} aria-disabled={blocked}>
      <Link to="/checkout" tabIndex={blocked ? -1 : undefined}>
        {loading ? (
          <>
            <Loader2 className="animate-spin" aria-hidden /> Re-checking prices…
          </>
        ) : (
          <>
            Checkout <ArrowRight />
          </>
        )}
      </Link>
    </Button>
  );
}

function Row({ k, v, strong, accent }: { k: string; v: string; strong?: boolean; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={cn('text-ink-600', strong && 'font-semibold text-ink')}>{k}</dt>
      <dd className={cn('tabular-nums', strong ? 'font-display text-xl font-bold text-ink' : 'text-ink', accent && 'text-forest')}>{v}</dd>
    </div>
  );
}
