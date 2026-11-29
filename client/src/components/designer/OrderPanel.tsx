/**
 * Live price for the current configuration (server quote) + material / finish / options /
 * quantity editing and Add to cart. Every number shown comes from POST /pricing/quote.
 */
import { AlertTriangle, Database, ShoppingCart } from 'lucide-react';
import type { PriceQuote, ProductAttribute, ProductDetail } from '@/types/api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/card';
import { formatMoney, cn } from '@/lib/utils';
import type { OptionValues } from '@/utils/designDeepLink';
import { NumberField, Section } from './controls';

export interface DesignerConfig {
  quantity: number;
  materialId?: string;
  finishId?: string;
  options: OptionValues;
}

/** Product attribute defaults (used when the deep link carries no options). */
export function defaultOptions(attributes: ProductAttribute[]): OptionValues {
  const out: OptionValues = {};
  for (const a of attributes) {
    if (a.defaultValue != null && ['string', 'number', 'boolean'].includes(typeof a.defaultValue)) out[a.key] = a.defaultValue as string | number | boolean;
    else if (a.required && a.type === 'select' && a.options[0]) out[a.key] = a.options[0].value;
    else if (a.required && a.type === 'boolean') out[a.key] = false;
    else if (a.required && a.type === 'number' && a.numberConfig?.min != null) out[a.key] = a.numberConfig.min;
  }
  return out;
}

function OptionControl({ a, value, onChange }: { a: ProductAttribute; value: string | number | boolean | undefined; onChange: (v: string | number | boolean | undefined) => void }) {
  if (a.type === 'select')
    return (
      <Select value={value != null ? String(value) : undefined} onValueChange={(v) => onChange(v)}>
        <SelectTrigger className="h-8 text-xs" aria-label={a.label}>
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          {a.options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  if (a.type === 'boolean') return <Switch checked={!!value} onCheckedChange={(c) => onChange(c)} aria-label={a.label} />;
  if (a.type === 'number')
    return <NumberField value={typeof value === 'number' ? value : undefined} onChange={(v) => onChange(v)} min={a.numberConfig?.min} max={a.numberConfig?.max} step={1} precision={0} />;
  return <Input className="h-8 text-xs" value={typeof value === 'string' ? value : ''} maxLength={a.textConfig?.maxLength ?? 120} onChange={(e) => onChange(e.target.value || undefined)} aria-label={a.label} />;
}

export function OrderPanel({
  detail,
  config,
  onConfig,
  quote,
  quoteLoading,
  quoteError,
  sizeLabel,
  csvRows,
  onAddToCart,
  adding,
  blockReason,
}: {
  detail: ProductDetail;
  config: DesignerConfig;
  onConfig: (c: DesignerConfig) => void;
  quote?: PriceQuote;
  quoteLoading: boolean;
  quoteError?: string;
  sizeLabel: string;
  csvRows?: number | null;
  onAddToCart: () => void;
  adding: boolean;
  blockReason?: string;
}) {
  const { product, attributes } = detail;
  const q = product.quantity;
  const setOpt = (key: string, v: string | number | boolean | undefined) => {
    const next = { ...config.options };
    if (v === undefined) delete next[key];
    else next[key] = v;
    onConfig({ ...config, options: next });
  };

  return (
    <div>
      <Section title="Configuration">
        <div className="flex items-center justify-between font-mono text-[11px]">
          <span className="text-ink-400">Size</span>
          <span>{sizeLabel}</span>
        </div>
        {product.materials.length > 0 && (
          <div className="space-y-1">
            <p className="text-[11px] text-ink-600">Material</p>
            <Select value={config.materialId} onValueChange={(v) => onConfig({ ...config, materialId: v })}>
              <SelectTrigger className="h-8 text-xs" aria-label="Material">
                <SelectValue placeholder="Choose material" />
              </SelectTrigger>
              <SelectContent>
                {product.materials.map((m) => (
                  <SelectItem key={m._id} value={m._id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {product.finishes.length > 0 && (
          <div className="space-y-1">
            <p className="text-[11px] text-ink-600">Finish</p>
            <Select value={config.finishId ?? '__none'} onValueChange={(v) => onConfig({ ...config, finishId: v === '__none' ? undefined : v })}>
              <SelectTrigger className="h-8 text-xs" aria-label="Finish">
                <SelectValue placeholder="Choose finish" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">No finish</SelectItem>
                {product.finishes.map((m) => (
                  <SelectItem key={m._id} value={m._id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {attributes.map((a) => (
          <div key={a._id} className={cn(a.type === 'boolean' ? 'flex items-center justify-between gap-2' : 'space-y-1')}>
            <p className="text-[11px] text-ink-600">
              {a.label}
              {a.required && <span className="text-copper"> *</span>}
            </p>
            <OptionControl a={a} value={config.options[a.key]} onChange={(v) => setOpt(a.key, v)} />
          </div>
        ))}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-ink-600">Quantity</p>
            <span className="font-mono text-[10px] text-ink-400">
              {q.min}-{q.max}
              {q.step > 1 ? ` · step ${q.step}` : ''}
            </span>
          </div>
          <NumberField value={config.quantity} precision={0} step={q.step || 1} min={q.min} max={q.max} onChange={(v) => onConfig({ ...config, quantity: Math.round(v / (q.step || 1)) * (q.step || 1) || q.min })} unit="pcs" />
          {csvRows != null && (
            <p className="flex items-center gap-1 text-[11px] text-forest">
              <Database className="h-3 w-3" /> Variable data attached: {csvRows} valid row{csvRows === 1 ? '' : 's'}
            </p>
          )}
        </div>
      </Section>

      <Section title="Price">
        {quoteError ? (
          <p className="flex items-start gap-1.5 rounded-md bg-red-50 px-2.5 py-2 text-[11px] text-red-800">
            <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
            {quoteError}
          </p>
        ) : !quote ? (
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-7 w-1/2" />
          </div>
        ) : (
          <div className={cn('space-y-1.5 transition-opacity', quoteLoading && 'opacity-60')}>
            <dl className="space-y-1 text-xs">
              {quote.lines.map((l) => (
                <div key={l.label} className="flex justify-between gap-2">
                  <dt className="text-ink-600">{l.label}</dt>
                  <dd className="font-mono tabular-nums">{formatMoney(l.amount, quote.currency)}</dd>
                </div>
              ))}
              {quote.discount.amount > 0 && (
                <div className="flex justify-between gap-2 text-forest">
                  <dt>Volume discount {quote.discount.percent}%</dt>
                  <dd className="font-mono tabular-nums">-{formatMoney(quote.discount.amount, quote.currency)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-2 text-ink-600">
                <dt>{quote.tax.label} ({Math.round(quote.tax.rate * 100)}%)</dt>
                <dd className="font-mono tabular-nums">{formatMoney(quote.tax.amount, quote.currency)}</dd>
              </div>
            </dl>
            <div className="flex items-end justify-between border-t pt-2">
              <div>
                <p className="eyebrow">Total incl. tax</p>
                <p className="font-mono text-[10px] text-ink-400">{formatMoney(quote.unitPriceInclTax, quote.currency)} / pc</p>
              </div>
              <p className="font-display text-2xl font-bold tabular-nums text-ink">{formatMoney(quote.total, quote.currency)}</p>
            </div>
            {quote.discount.nextTier && (
              <p className="rounded-md bg-forest-100 px-2.5 py-1.5 text-[11px] text-forest">
                Add {quote.discount.nextTier.unitsAway} more for {quote.discount.nextTier.percent}% off.
              </p>
            )}
          </div>
        )}
        <Button className="w-full" size="lg" onClick={onAddToCart} loading={adding} disabled={!quote || !!quoteError || !!blockReason}>
          <ShoppingCart /> Add to cart
        </Button>
        {blockReason && <p className="text-center text-[11px] text-red-700">{blockReason}</p>}
        <p className="text-center text-[10px] text-muted-foreground">Saves your design first. Prices are re-checked at checkout.</p>
      </Section>
    </div>
  );
}
