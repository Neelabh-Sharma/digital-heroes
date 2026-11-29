import { AlertCircle, ArrowDown, Clock, ShieldCheck } from 'lucide-react';
import type { DiscountTier, PriceQuote } from '@/types/api';
import { PriceBreakdown } from '@/components/pricing/PriceBreakdown';
import { DiscountNudge, DiscountTiers } from '@/components/pricing/DiscountTiers';
import { Button } from '@/components/ui/button';
import type { QuoteFieldError } from '@/hooks/useQuote';
import { cn, formatMoney } from '@/lib/utils';

export interface PricePanelProps {
  quote?: PriceQuote;
  updating: boolean;
  error: { message: string; fields: QuoteFieldError[] } | null;
  clientIssues: string[];
  tiers: DiscountTier[];
  quantity: number;
  maxQty: number;
  leadTimeDays: number;
  onQuantity: (q: number) => void;
  onContinue: () => void;
  className?: string;
}

/** Sticky "job ticket" summarising the live server quote. */
export function PricePanel({ quote, updating, error, clientIssues, tiers, quantity, maxQty, leadTimeDays, onQuantity, onContinue, className }: PricePanelProps) {
  const blocked = clientIssues.length > 0 || !!error;
  return (
    <div className={cn('space-y-4', className)}>
      <div className="overflow-hidden rounded-xl border border-ink/10 bg-card shadow-card">
        <div className="grid-paper-dark flex items-center justify-between bg-ink px-5 py-2.5 text-paper">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-paper/70">Live quote</span>
          <span className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-paper/60">
            <span className={cn('h-1.5 w-1.5 rounded-full', blocked ? 'bg-amber-400' : updating ? 'animate-pulse bg-copper-500' : 'bg-emerald-400')} aria-hidden />
            {blocked ? 'needs attention' : updating ? 'pricing…' : 'server priced'}
          </span>
        </div>
        <div className="p-5">
          {clientIssues.length > 0 ? (
            <Issues title="Finish the configuration" items={clientIssues} />
          ) : error ? (
            <Issues title={error.message} items={error.fields.map((f) => (f.path ? `${f.path}: ${f.message}` : f.message))} />
          ) : (
            <PriceBreakdown quote={quote} loading={updating} className={cn(updating && 'opacity-80 transition-opacity')} />
          )}
          <DiscountNudge quote={!blocked ? quote : undefined} onApply={onQuantity} maxQty={maxQty} className="mt-4" />
          <Button size="lg" className="mt-4 w-full" onClick={onContinue} disabled={blocked}>
            Continue to artwork <ArrowDown />
          </Button>
          <div className="mt-4 grid grid-cols-2 gap-2 text-[11px] text-ink-600">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-forest" /> Proof before print
            </span>
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-forest" /> ~{leadTimeDays} working days
            </span>
          </div>
        </div>
      </div>
      <DiscountTiers tiers={tiers} quantity={quantity} onPick={onQuantity} maxQty={maxQty} />
      {quote && !blocked && quote.setupFee > 0 && (
        <p className="px-1 text-[11px] leading-relaxed text-ink-400">Includes a one-off {formatMoney(quote.setupFee, quote.currency)} set-up per line (plates / cutter path) - larger runs spread it thinner.</p>
      )}
    </div>
  );
}

function Issues({ title, items }: { title: string; items: string[] }) {
  return (
    <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
      <p className="flex items-center gap-2 font-semibold">
        <AlertCircle className="h-4 w-4" /> {title}
      </p>
      {items.length > 0 && (
        <ul className="ml-6 mt-1.5 list-disc space-y-0.5 text-[13px]">
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
