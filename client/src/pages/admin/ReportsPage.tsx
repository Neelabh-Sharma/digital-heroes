/** Reports: KPIs, revenue by day, orders by status, product-family throughput, top products, Xero CSV export. */
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage, get } from '@/services/api';
import { formatMoney } from '@/lib/utils';
import type { OrderStatus, ReportSummary } from '@/types/api';
import { STATUS_LABEL, blobErrorMessage, downloadAuthenticated, isoDate } from '@/components/dashboard/lib';
import { ChipFilter, Panel, StatCard } from '@/components/dashboard/ui';

const INK = '#141A26';
const COPPER = '#C8642D';
const FOREST = '#1F4D3A';
const GRID = 'rgba(20,26,38,0.08)';
const STATUS_COLOR: Record<OrderStatus, string> = {
  QUOTE: '#9AA0AE',
  ORDER: '#3A4458',
  ARTWORK: '#D97A43',
  PROOF: COPPER,
  PRODUCTION: INK,
  COMPLETED: FOREST,
  CANCELLED: '#C0392B',
};

type Preset = '7' | '30' | '90' | '365' | 'custom';
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDate(d);
};
const compactRupees = (paise: number) => {
  const r = paise / 100;
  if (r >= 1e7) return `₹${(r / 1e7).toFixed(1)}Cr`;
  if (r >= 1e5) return `₹${(r / 1e5).toFixed(1)}L`;
  if (r >= 1e3) return `₹${(r / 1e3).toFixed(1)}k`;
  return `₹${Math.round(r)}`;
};

export default function AdminReportsPage() {
  const [preset, setPreset] = useState<Preset>('30');
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(isoDate(new Date()));
  const [exporting, setExporting] = useState(false);

  const q = useQuery({ queryKey: ['reports', from, to], queryFn: () => get<ReportSummary>('/reports/summary', { from, to }), placeholderData: keepPreviousData, enabled: !!from && !!to && from <= to });
  const r = q.data;

  function applyPreset(p: Preset) {
    setPreset(p);
    if (p !== 'custom') {
      setFrom(daysAgo(Number(p) - 1));
      setTo(isoDate(new Date()));
    }
  }

  async function exportXero() {
    setExporting(true);
    try {
      await downloadAuthenticated('/reports/xero-export.csv', { from, to }, `xero-invoices_${from}_${to}.csv`);
      toast.success('Xero CSV downloaded', { description: 'Import it in Xero under Business → Invoices → Import.' });
    } catch (e) {
      toast.error(await blobErrorMessage(e, 'Export failed'));
    } finally {
      setExporting(false);
    }
  }

  const daily = (r?.revenueByDay ?? []).map((d) => ({ ...d, label: new Date(d.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) }));
  const statuses = (r?.byStatus ?? []).map((s) => ({ ...s, label: STATUS_LABEL[s.status] ?? s.status }));
  const families = [...(r?.byCategory ?? [])].sort((a, b) => b.revenue - a.revenue);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Business"
        title="Reports"
        description="Revenue counts paid orders only. All amounts include tax unless stated."
        actions={
          <Button onClick={exportXero} loading={exporting} disabled={from > to}>
            <FileSpreadsheet /> Xero CSV export
          </Button>
        }
      />

      <Card className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
        <ChipFilter
          value={preset}
          onChange={applyPreset}
          options={[
            { value: '7', label: '7 days' },
            { value: '30', label: '30 days' },
            { value: '90', label: '90 days' },
            { value: '365', label: '12 months' },
            { value: 'custom', label: 'Custom' },
          ]}
        />
        <div className="grid grid-cols-2 gap-2 md:ml-auto md:w-[320px]">
          <Input type="date" value={from} max={to} onChange={(e) => { setFrom(e.target.value); setPreset('custom'); }} aria-label="From" />
          <Input type="date" value={to} min={from} onChange={(e) => { setTo(e.target.value); setPreset('custom'); }} aria-label="To" />
        </div>
      </Card>

      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Revenue" value={formatMoney(r?.totals.revenue)} loading={q.isLoading} tone="ink" hint={`Tax ${formatMoney(r?.totals.tax)}`} />
            <StatCard label="Orders" value={r?.totals.orders ?? 0} loading={q.isLoading} hint={`${r?.totals.paidOrders ?? 0} paid`} />
            <StatCard label="Avg. order value" value={formatMoney(r?.totals.averageOrderValue)} loading={q.isLoading} />
            <StatCard label="Items produced" value={(r?.totals.itemsProduced ?? 0).toLocaleString('en-IN')} loading={q.isLoading} tone="forest" hint={`${r?.totals.customers ?? 0} customers`} />
          </div>

          <div className={`grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] ${q.isFetching ? 'opacity-70' : ''}`}>
            <Panel title="Revenue by day" eyebrow={`${from} → ${to}`}>
              {q.isLoading ? (
                <Skeleton className="h-64" />
              ) : !daily.length ? (
                <p className="py-16 text-center text-sm text-muted-foreground">No paid orders in this range.</p>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={COPPER} stopOpacity={0.35} />
                          <stop offset="100%" stopColor={COPPER} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6B7385' }} tickLine={false} axisLine={false} minTickGap={24} />
                      <YAxis tickFormatter={compactRupees} tick={{ fontSize: 11, fill: '#6B7385' }} tickLine={false} axisLine={false} width={56} />
                      <Tooltip
                        formatter={(v: number, name: string) => (name === 'revenue' ? [formatMoney(v), 'Revenue'] : [v, 'Orders'])}
                        contentStyle={{ borderRadius: 8, border: '1px solid #E2D9CA', fontSize: 12 }}
                      />
                      <Area type="monotone" dataKey="revenue" stroke={COPPER} strokeWidth={2} fill="url(#rev)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title="Orders by status">
              {q.isLoading ? (
                <Skeleton className="h-64" />
              ) : !statuses.length ? (
                <p className="py-16 text-center text-sm text-muted-foreground">No orders in this range.</p>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={statuses} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={GRID} horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#6B7385' }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="label" tick={{ fontSize: 11, fill: '#3A4458' }} tickLine={false} axisLine={false} width={80} />
                      <Tooltip cursor={{ fill: 'rgba(20,26,38,0.04)' }} contentStyle={{ borderRadius: 8, border: '1px solid #E2D9CA', fontSize: 12 }} />
                      <Bar dataKey="count" name="Orders" radius={[0, 4, 4, 0]} barSize={16}>
                        {statuses.map((s) => (
                          <Cell key={s.status} fill={STATUS_COLOR[s.status] ?? INK} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          <Panel title="Product-family throughput" eyebrow="By division">
            {q.isLoading ? (
              <Skeleton className="h-48" />
            ) : !families.length ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No items in this range.</p>
            ) : (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={families} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="categoryName" tick={{ fontSize: 10, fill: '#6B7385' }} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => (v.length > 12 ? `${v.slice(0, 11)}…` : v)} />
                      <YAxis tickFormatter={compactRupees} tick={{ fontSize: 11, fill: '#6B7385' }} tickLine={false} axisLine={false} width={56} />
                      <Tooltip formatter={(v: number) => [formatMoney(v), 'Revenue']} cursor={{ fill: 'rgba(20,26,38,0.04)' }} contentStyle={{ borderRadius: 8, border: '1px solid #E2D9CA', fontSize: 12 }} />
                      <Bar dataKey="revenue" fill={INK} radius={[4, 4, 0, 0]} barSize={28} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="-mx-4 sm:-mx-5 lg:mx-0">
                  <Table>
                    <THead>
                      <TR>
                        <TH>Division</TH>
                        <TH className="text-right">Orders</TH>
                        <TH className="text-right">Items</TH>
                        <TH className="text-right">Qty</TH>
                        <TH className="text-right">Done</TH>
                        <TH className="text-right">Revenue</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {families.map((f) => (
                        <TR key={f.categorySlug}>
                          <TD className="whitespace-nowrap text-sm font-medium">{f.categoryName}</TD>
                          <TD className="text-right font-mono text-xs">{f.orders}</TD>
                          <TD className="text-right font-mono text-xs">{f.items}</TD>
                          <TD className="text-right font-mono text-xs">{f.quantity.toLocaleString('en-IN')}</TD>
                          <TD className="text-right font-mono text-xs text-forest">{f.completedItems}</TD>
                          <TD className="whitespace-nowrap text-right font-semibold tabular-nums">{formatMoney(f.revenue)}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
              </div>
            )}
          </Panel>

          <Panel title="Top products">
            {q.isLoading ? (
              <Skeleton className="h-40" />
            ) : !r?.topProducts.length ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No products sold in this range.</p>
            ) : (
              <ol className="space-y-3">
                {r.topProducts.map((p, i) => {
                  const max = r.topProducts[0]?.revenue || 1;
                  return (
                    <li key={p.productId} className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-3">
                      <span className="font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>
                      <div className="min-w-0">
                        <div className="flex justify-between gap-2 text-sm">
                          <span className="truncate font-medium">{p.name}</span>
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{p.quantity.toLocaleString('en-IN')} pcs</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-copper" style={{ width: `${Math.max(3, (p.revenue / max) * 100)}%` }} />
                        </div>
                      </div>
                      <span className="whitespace-nowrap text-right text-sm font-semibold tabular-nums">{formatMoney(p.revenue)}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
