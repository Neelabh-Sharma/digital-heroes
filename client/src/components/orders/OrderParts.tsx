/** Order presentation pieces shared by the customer and admin order detail pages. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Clock, FileImage, FileText, Layers, Palette, Upload } from 'lucide-react';
import { ProofBadge, OrderStatusBadge } from '@/components/common/StatusBadge';
import { Card } from '@/components/ui/card';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import type { Order, OrderItem, StatusHistoryEntry } from '@/types/api';
import { Spec } from '@/components/dashboard/ui';
import { titleCaseSlug } from '@/components/dashboard/lib';

/** Human labels for an item's configuration (size, qty, material, finish, options). */
export function configurationLines(item: OrderItem): { label: string; value: string }[] {
  const c = item.configuration;
  const out = [
    { label: 'Size', value: `${c.widthMm} × ${c.heightMm} mm` },
    { label: 'Quantity', value: c.quantity.toLocaleString('en-IN') },
  ];
  if (c.materialName) out.push({ label: 'Material', value: c.materialName });
  if (c.finishName) out.push({ label: 'Finish', value: c.finishName });
  const labels = c.optionLabels ?? {};
  const keys = new Set([...Object.keys(labels), ...Object.keys(c.options ?? {})]);
  keys.forEach((k) => {
    const raw = c.options?.[k];
    const value = labels[k] ?? (typeof raw === 'boolean' ? (raw ? 'Yes' : 'No') : raw != null ? String(raw) : '');
    if (value) out.push({ label: titleCaseSlug(k.replace(/_/g, '-')), value });
  });
  return out;
}

const SOURCE: Record<OrderItem['artworkSource'], { label: string; icon: ReactNode }> = {
  designer: { label: 'Designer', icon: <Palette className="h-3.5 w-3.5" /> },
  upload: { label: 'Uploaded file', icon: <Upload className="h-3.5 w-3.5" /> },
  none: { label: 'No artwork', icon: <FileText className="h-3.5 w-3.5" /> },
};

/**
 * One order line: artwork preview, configuration specs, price and proof state.
 * `proofHref` links to the proof page; `actions` / `footer` let each page add role-specific controls.
 */
export function OrderItemCard({ item, currency, proofHref, actions, footer }: { item: OrderItem; currency?: string; proofHref?: string; actions?: ReactNode; footer?: ReactNode }) {
  const lines = configurationLines(item);
  const src = SOURCE[item.artworkSource] ?? SOURCE.none;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:p-5">
        <div className="relative flex aspect-[4/3] w-full shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-paper-200 grid-paper sm:w-44">
          {item.previewUrl ? (
            <img src={item.previewUrl} alt={`Artwork preview for line ${item.lineNumber}`} className="max-h-full max-w-full object-contain p-2" loading="lazy" />
          ) : (
            <div className="flex flex-col items-center gap-1 text-ink-300">
              <FileImage className="h-6 w-6" />
              <span className="font-mono text-[10px] uppercase">No preview</span>
            </div>
          )}
          <span className="absolute left-2 top-2 rounded bg-ink/85 px-1.5 py-0.5 font-mono text-[10px] text-paper">L{item.lineNumber}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="eyebrow">{item.productSnapshot.categoryName}</div>
              <h3 className="truncate font-display text-base font-semibold">{item.productSnapshot.name}</h3>
            </div>
            <div className="text-right">
              <div className="font-display text-lg font-bold tabular-nums">{formatMoney(item.lineTotal, currency)}</div>
              {item.pricing?.unitPriceInclTax != null && <div className="font-mono text-[10px] text-muted-foreground">{formatMoney(item.pricing.unitPriceInclTax, currency)} / unit incl. tax</div>}
            </div>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
            {lines.map((l) => (
              <Spec key={l.label} label={l.label}>
                {l.value}
              </Spec>
            ))}
            <Spec label="Artwork">
              <span className="inline-flex items-center gap-1">
                {src.icon}
                {src.label}
                {item.csvJob && (
                  <span className="ml-1 inline-flex items-center gap-0.5 font-mono text-[10px] uppercase text-forest">
                    <Layers className="h-3 w-3" /> VDP
                  </span>
                )}
              </span>
            </Spec>
          </dl>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <ProofBadge state={item.proofState} />
            {proofHref && item.proof && (
              <Link to={proofHref} className="text-xs font-semibold text-copper-700 hover:underline">
                {item.proofState === 'pending' ? 'Review proof →' : 'View proof →'}
              </Link>
            )}
            {actions && <div className="ml-auto flex flex-wrap gap-2">{actions}</div>}
          </div>
        </div>
      </div>
      {footer && <div className="border-t bg-paper-50 px-4 py-3 sm:px-5">{footer}</div>}
    </Card>
  );
}

/** Server-computed totals (never recomputed client-side). */
export function PriceBreakdown({ order }: { order: Order }) {
  const t = order.totals;
  const cur = order.currency;
  return (
    <dl className="space-y-2 text-sm">
      <Row label="Subtotal (ex tax)" value={formatMoney(t.subtotal, cur)} />
      {t.discount > 0 && <Row label="Volume discount" value={`− ${formatMoney(t.discount, cur)}`} className="text-forest" />}
      <Row label="Net" value={formatMoney(t.net, cur)} />
      <Row label={`${t.taxLabel || 'Tax'} (${Math.round((t.taxRate ?? 0) * 1000) / 10}%)`} value={formatMoney(t.tax, cur)} />
      <div className="my-2 h-px bg-border" />
      <Row label="Total" value={formatMoney(t.total, cur)} className="font-display text-base font-bold" />
      <p className="pt-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Priced by the server · {cur?.toUpperCase()}</p>
    </dl>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3', className)}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** Vertical status history, newest first. */
export function StatusTimeline({ history }: { history: StatusHistoryEntry[] }) {
  const entries = [...(history ?? [])].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  if (!entries.length) return <p className="text-sm text-muted-foreground">No status changes recorded yet.</p>;
  return (
    <ol className="relative space-y-4 border-l border-border pl-5">
      {entries.map((e, i) => (
        <li key={`${e.at}-${i}`} className="relative">
          <span className={cn('absolute -left-[26px] top-1 h-3 w-3 rounded-full border-2 border-background', i === 0 ? 'bg-copper' : e.to === 'COMPLETED' ? 'bg-forest' : 'bg-ink-300')} />
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={e.to} />
            {e.from && <span className="font-mono text-[10px] uppercase text-muted-foreground">from {e.from}</span>}
          </div>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
            <Clock className="h-3 w-3" />
            {formatDate(e.at, true)}
            {e.byRole && <span>· {e.byRole}</span>}
          </div>
          {e.note && <p className="mt-1 text-sm text-ink-600">{e.note}</p>}
        </li>
      ))}
    </ol>
  );
}
