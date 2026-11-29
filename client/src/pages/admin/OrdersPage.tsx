/**
 * Admin job database: search + filters kept in the URL (shareable), paginated table.
 * GET /orders?q=&status=&category=&customer=&from=&to=&archived=&page=
 */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Lock, Package, Search, X } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { OrderStatusBadge, PaymentBadge } from '@/components/common/StatusBadge';
import { Card } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Switch, Table, TBody, TD, TH, THead, TR, Tooltip } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { errorMessage, get } from '@/services/api';
import { formatDate, formatMoney } from '@/lib/utils';
import type { Category, OrderStatus } from '@/types/api';
import { ALL_STATUSES, STATUS_LABEL, customerOf, qk, titleCaseSlug, useDebounced } from '@/components/dashboard/lib';
import { NativeSelect, Pagination, TableSkeleton } from '@/components/dashboard/ui';
import { fetchOrders } from '@/components/orders/orderQueries';

export default function AdminOrdersPage() {
  const [sp, setSp] = useSearchParams();
  const status = (sp.get('status') ?? '') as OrderStatus | '';
  const category = sp.get('category') ?? '';
  const customer = sp.get('customer') ?? '';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const archived = sp.get('archived') === 'true';
  const page = Number(sp.get('page') ?? 1) || 1;
  const [search, setSearch] = useState(sp.get('q') ?? '');
  const q = useDebounced(search, 350);

  const set = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(sp);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!('page' in patch)) next.delete('page');
    setSp(next, { replace: true });
  };
  useEffect(() => {
    if ((sp.get('q') ?? '') !== q) set({ q: q || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const categories = useQuery({ queryKey: [...qk.products, 'categories'], queryFn: () => get<Category[]>('/products/categories'), staleTime: 5 * 60_000 });
  const list = useQuery({
    queryKey: [...qk.orders, 'admin', { q, status, category, customer, from, to, archived, page }],
    queryFn: () => fetchOrders({ q, statuses: status ? [status] : [], category, customer, from, to, archived, page, limit: 25 }),
    placeholderData: keepPreviousData,
  });
  const hasFilters = !!(q || status || category || customer || from || to || archived);

  return (
    <div>
      <PageHeader eyebrow="Operations" title="Orders" description="Search every job by order number, customer name or email. Filter by stage, product family and date." />

      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Order no., customer, email…" className="pl-9" aria-label="Search orders" />
          </div>
          <NativeSelect aria-label="Status" value={status} onChange={(e) => set({ status: e.target.value || undefined })}>
            <option value="">All stages</option>
            {ALL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect aria-label="Product family" value={category} onChange={(e) => set({ category: e.target.value || undefined })}>
            <option value="">All product families</option>
            {(categories.data ?? []).map((c) => (
              <option key={c._id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
          <Input type="date" value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value || undefined })} aria-label="From date" />
          <Input type="date" value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value || undefined })} aria-label="To date" />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={archived} onCheckedChange={(v) => set({ archived: v ? 'true' : undefined })} aria-label="Show archived" />
            <Label>Archived only</Label>
          </label>
          {customer && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-mono text-[11px]">
              customer {customer.slice(-6)}
              <button onClick={() => set({ customer: undefined })} aria-label="Clear customer filter">
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          {hasFilters && (
            <Button
              variant="link"
              size="sm"
              className="ml-auto"
              onClick={() => {
                setSearch('');
                setSp(new URLSearchParams(), { replace: true });
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
      </Card>

      {list.isLoading ? (
        <Card>
          <TableSkeleton rows={8} cols={6} />
        </Card>
      ) : list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.data.length ? (
        <EmptyState icon={<Package className="h-5 w-5" />} title="No orders match" description={hasFilters ? 'Try widening the filters.' : 'Orders will appear here as customers check out.'} />
      ) : (
        <>
          <Card className={list.isFetching ? 'opacity-70 transition-opacity' : ''}>
            <Table>
              <THead>
                <TR>
                  <TH>Order</TH>
                  <TH>Customer</TH>
                  <TH>Product families</TH>
                  <TH className="text-right">Total</TH>
                  <TH>Payment</TH>
                  <TH>Status</TH>
                  <TH>Prod.</TH>
                  <TH>Placed</TH>
                </TR>
              </THead>
              <TBody>
                {list.data.data.map((o) => {
                  const c = customerOf(o);
                  return (
                    <TR key={o._id}>
                      <TD className="whitespace-nowrap">
                        <Link to={`/admin/orders/${o._id}`} className="font-mono text-xs font-semibold hover:text-copper-700">
                          {o.orderNumber}
                        </Link>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          {o.itemCount} item{o.itemCount === 1 ? '' : 's'}
                          {o.archivedAt ? ' · archived' : ''}
                        </div>
                      </TD>
                      <TD className="min-w-[160px]">
                        <div className="text-sm">{c.name}</div>
                        <div className="max-w-[200px] truncate text-xs text-muted-foreground">{c.email}</div>
                      </TD>
                      <TD className="min-w-[140px] text-xs">{o.categorySlugs?.map(titleCaseSlug).join(', ') || '-'}</TD>
                      <TD className="whitespace-nowrap text-right font-semibold tabular-nums">{formatMoney(o.totals?.total, o.currency)}</TD>
                      <TD>
                        <PaymentBadge status={o.paymentStatus} />
                      </TD>
                      <TD>
                        <OrderStatusBadge status={o.status} />
                      </TD>
                      <TD>
                        {o.productionReady ? (
                          <Tooltip content="All proofs approved - production ready">
                            <CheckCircle2 className="h-4 w-4 text-forest" aria-label="Production ready" />
                          </Tooltip>
                        ) : (
                          <Tooltip content="Locked until all proofs are approved">
                            <Lock className="h-4 w-4 text-ink-300" aria-label="Not production ready" />
                          </Tooltip>
                        )}
                      </TD>
                      <TD className="whitespace-nowrap font-mono text-xs">{formatDate(o.createdAt)}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </Card>
          <Pagination meta={list.data.meta} onPage={(p) => set({ page: String(p) })} />
        </>
      )}
    </div>
  );
}
