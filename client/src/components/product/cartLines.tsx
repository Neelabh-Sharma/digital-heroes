/** Cart helpers shared by the cart and checkout pages: server re-quotes and line summaries. */
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { FileImage, PenTool } from 'lucide-react';
import type { PriceQuote, QuoteRequest } from '@/types/api';
import { useCart, type CartLine } from '@/store/cart';
import { fetchQuote, quoteErrorInfo, quoteKey } from '@/hooks/useQuote';

/** "GST (18%)" when the rate is known. */
export const taxRowLabel = (label: string, rate?: number) => (rate != null ? `${label} (${Math.round(rate * 1000) / 10}%)` : label);

export const lineQuoteRequest = (l: CartLine): QuoteRequest => {
  const { productId, widthMm, heightMm, quantity, materialId, finishId, options } = l.item;
  return { productId, widthMm, heightMm, quantity, materialId, finishId, options };
};

/** Re-prices every cart line on the server (prices may have changed since it was added). */
export function useCartQuotes(lines: CartLine[]) {
  const update = useCart((s) => s.update);
  const results = useQueries({
    queries: lines.map((l) => ({
      queryKey: quoteKey(lineQuoteRequest(l)),
      queryFn: () => fetchQuote(lineQuoteRequest(l)),
      staleTime: 0,
      retry: false,
    })),
  });
  // keep the persisted display quote fresh
  const signature = results.map((r) => r.dataUpdatedAt).join(',');
  useEffect(() => {
    results.forEach((r, i) => {
      const line = lines[i];
      if (r.data && line && line.quote?.total !== r.data.total) update(line.key, { quote: r.data });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const lineState = lines.map((l, i) => {
    const r = results[i];
    return { line: l, quote: (r?.data ?? l.quote) as PriceQuote | undefined, fresh: !!r?.data, loading: !!r?.isFetching, error: r?.isError ? quoteErrorInfo(r.error) : null };
  });
  const totals = lineState.reduce(
    (acc, s) => {
      if (!s.quote) return acc;
      acc.subtotal += s.quote.subtotal;
      acc.discount += s.quote.discount.amount;
      acc.tax += s.quote.tax.amount;
      acc.total += s.quote.total;
      acc.currency = s.quote.currency;
      return acc;
    },
    { subtotal: 0, discount: 0, tax: 0, total: 0, currency: 'inr' },
  );
  const taxLabel = lineState.find((s) => s.quote)?.quote?.tax.label ?? 'GST';
  // a single rate for the whole cart (shown as "GST (18%)"); undefined when lines differ
  const rates = [...new Set(lineState.flatMap((s) => (s.quote ? [s.quote.tax.rate] : [])))];
  const taxRate = rates.length === 1 ? rates[0] : undefined;
  return {
    lineState,
    totals,
    taxLabel,
    taxRate,
    anyLoading: lineState.some((s) => s.loading),
    anyError: lineState.some((s) => s.error),
    allFresh: lineState.every((s) => s.fresh),
  };
}

export function LineSummary({ line, compact }: { line: CartLine; compact?: boolean }) {
  const { item } = line;
  const specs = [`${item.widthMm}×${item.heightMm} mm`, `${item.quantity.toLocaleString('en-IN')} pcs`, line.materialName, line.finishName].filter(Boolean) as string[];
  return (
    <div className="min-w-0">
      <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-copper-700">{line.categoryName}</div>
      <Link to={`/p/${line.productSlug}`} className="font-display font-semibold text-ink hover:underline">
        {line.productName}
      </Link>
      <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[11px] text-ink-600">
        {specs.map((s, i) => (
          <span key={s + i}>
            {i > 0 && <span className="mr-2 text-ink-300">·</span>}
            {s}
          </span>
        ))}
      </div>
      {!compact && line.optionSummary && line.optionSummary.length > 0 && <div className="mt-1 text-xs text-ink-400">{line.optionSummary.join(' · ')}</div>}
      <div className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-md bg-paper-200 px-2 py-1 text-xs text-ink-700">
        {item.designId ? <PenTool className="h-3 w-3 shrink-0" /> : <FileImage className="h-3 w-3 shrink-0" />}
        <span className="truncate">{line.artworkLabel}</span>
        {item.csvJobId && <span className="shrink-0 rounded bg-forest-100 px-1 font-mono text-[9.5px] uppercase text-forest">CSV</span>}
      </div>
    </div>
  );
}
