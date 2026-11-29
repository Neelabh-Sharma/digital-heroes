/**
 * Admin job database: search + filters kept in the URL (shareable), stage chips with counts,
 * sortable columns (within the loaded page), clickable rows, card layout on mobile.
 * GET /orders?q=&status=&category=&customer=&from=&to=&archived=&page=
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight, Lock, Package, Search, X } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { OrderStatusBadge, PaymentBadge } from '@/components/common/StatusBadge';
import { Card, Skeleton } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Switch, TBody, TD, TH, THead, TR, Tooltip } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { errorMessage, get } from '@/services/api';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import type { AdminOverview, Category, Order, OrderStatus } from '@/types/api';
import { ALL_STATUSES, STATUS_LABEL, customerOf, qk, titleCaseSlug, useDebounced } from '@/components/dashboard/lib';
import { ChipFilter, NativeSelect, Pagination } from '@/components/dashboard/ui';
import { fetchOrders } from '@/components/orders/orderQueries';
import { SortTH, useSortedRows } from '@/components/admin/adminUi';

type SortKey = 'order' | 'customer' | 'total' | 'status' | 'placed';
const STAGE_RANK = Object.fromEntries(ALL_STATUSES.map((s, i) => [s, i])) as Record<OrderStatus, number>;
const SORT_ACCESSORS: Record<SortKey, (o: Order) => string | number | undefined> = {
  order: (o) => o.orderNumber,
  customer: (o) => customerOf(o).name,
  total: (o) => o.totals?.total,
  status: (o) => STAGE_RANK[o.status],
  placed: (o) => new Date(o.createdAt).getTime(),
};

export default function AdminOrdersPage() {
  const navigate = useNavigate();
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
  // Same key as the admin layout / overview, so stage counts are usually already cached.
  const overview = useQuery({ queryKey: [...qk.admin, 'overview'], queryFn: () => get<AdminOverview>('/admin/overview'), staleTime: 30_000 });
  const list = useQuery({
    queryKey: [...qk.orders, 'admin', { q, status, category, customer, from, to, archived, page }],
    queryFn: () => fetchOrders({ q, statuses: status ? [status] : [], category, customer, from, to, archived, page, limit: 25 }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  const { sorted, sort, toggle } = useSortedRows<Order, SortKey>(rows, SORT_ACCESSORS, { key: 'placed', dir: 'desc' });
  const hasFilters = !!(q || status || category || customer || from || to || archived);
  const otherFilters = !!(q || category || customer || from || to || archived);

  // Stage counts are global (non-archived) - only meaningful when no other filter narrows the list.
  const counts = !otherFilters ? overview.data?.counts : undefined;
  const allCount = counts ? ALL_STATUSES.reduce((n, s) => n + (counts[s] ?? 0), 0) : undefined;
  const chipOptions: { value: OrderStatus | ''; label: string; count?: number }[] = [
    { value: '', label: 'All', count: allCount },
    ...ALL_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s], count: counts?.[s] })),
  ];

  const clearAll = () => {
    setSearch('');
    setSp(new URLSearchParams(), { replace: true });
  };
  const open = (o: Order) => navigate(`/admin/orders/${o._id}`);

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Operations" title="Orders" description="Search every job by order number, customer name or email. Filter by stage, product family and date." />

      <Card className="space-y-3 p-3 sm:p-4">
        <ChipFilter value={status} onChange={(v) => set({ status: v || undefined })} options={chipOptions} />
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          <div className="relative col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
            <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Order no., customer, email…" className="pl-9 pr-9" aria-label="Search orders" />
            {search && (
              <button type="button" onClick={() => setSearch('')} className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-ink-400 hover:bg-muted hover:text-ink" aria-label="Clear search">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <NativeSelect aria-label="Product family" className="col-span-2 lg:col-span-1" value={category} onChange={(e) => set({ category: e.target.value || undefined })}>
            <option value="">All product families</option>
            {(categories.data ?? []).map((c) => (
              <option key={c._id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
          <Input type="date" value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value || undefined })} aria-label="Placed from" />
          <Input type="date" value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value || undefined })} aria-label="Placed to" />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={archived} onCheckedChange={(v) => set({ archived: v ? 'true' : undefined })} aria-label="Show archived" />
            <Label>Archived only</Label>
          </label>
          {customer && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted py-1 pl-2.5 pr-1 font-mono text-[11px]">
              customer …{customer.slice(-6)}
              <button onClick={() => set({ customer: undefined })} aria-label="Clear customer filter" className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-paper-300">
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          <span className="ml-auto font-mono text-[11px] text-muted-foreground" aria-live="polite">
            {list.data ? `${list.data.meta.total} order${list.data.meta.total === 1 ? '' : 's'}` : ''}
          </span>
          {hasFilters && (
            <Button variant="link" size="sm" onClick={clearAll}>
              Clear filters
            </Button>
          )}
        </div>
      </Card>

      {list.isLoading ? (
        <OrdersSkeleton />
      ) : list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title={hasFilters ? 'No orders match these filters' : 'No orders yet'}
          description={hasFilters ? 'Try a different stage, a wider date range or a shorter search.' : 'Orders will appear here as customers check out.'}
          action={
            hasFilters ? (
              <Button variant="outline" size="sm" onClick={clearAll}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Desktop / tablet table */}
          <Card className={cn('hidden overflow-hidden transition-opacity md:block', list.isFetching && 'opacity-70')}>
            <div className="relative w-full overflow-x-auto">
              <table className="w-full caption-bottom text-sm">
                <THead>
                  <TR className="hover:bg-transparent">
                    <SortTH label="Order" sortKey="order" sort={sort} onSort={toggle} />
                    <SortTH label="Customer" sortKey="customer" sort={sort} onSort={toggle} />
                    <TH className="hidden xl:table-cell">Product families</TH>
                    <SortTH label="Total" sortKey="total" sort={sort} onSort={toggle} align="right" />
                    <TH>Payment</TH>
                    <SortTH label="Stage" sortKey="status" sort={sort} onSort={toggle} />
                    <TH>
                      <span className="sr-only">Production readiness</span>
                      <span aria-hidden>Prod.</span>
                    </TH>
                    <SortTH label="Placed" sortKey="placed" sort={sort} onSort={toggle} />
                    <TH className="w-8">
                      <span className="sr-only">Open</span>
                    </TH>
                  </TR>
                </THead>
                <TBody>
                  {sorted.map((o) => {
                    const c = customerOf(o);
                    return (
                      <TR key={o._id} className="group cursor-pointer" onClick={() => open(o)}>
                        <TD className="whitespace-nowrap">
                          <Link to={`/admin/orders/${o._id}`} onClick={(e) => e.stopPropagation()} className="rounded font-mono text-xs font-semibold hover:text-copper-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            {o.orderNumber}
                          </Link>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {o.itemCount} item{o.itemCount === 1 ? '' : 's'}
                            {o.archivedAt ? ' · archived' : ''}
                          </div>
                        </TD>
                        <TD className="min-w-[160px]">
                          <div className="text-sm">{c.name}</div>
                          <div className="max-w-[220px] truncate text-xs text-muted-foreground">{c.email}</div>
                        </TD>
                        <TD className="hidden min-w-[140px] text-xs xl:table-cell">{o.categorySlugs?.map(titleCaseSlug).join(', ') || '-'}</TD>
                        <TD className="whitespace-nowrap text-right font-semibold tabular-nums">{formatMoney(o.totals?.total, o.currency)}</TD>
                        <TD>
                          <PaymentBadge status={o.paymentStatus} />
                        </TD>
                        <TD>
                          <OrderStatusBadge status={o.status} />
                        </TD>
                        <TD>
                          <ReadyIcon ready={o.productionReady} />
                        </TD>
                        <TD className="whitespace-nowrap font-mono text-xs">{formatDate(o.createdAt)}</TD>
                        <TD className="pl-0 pr-3">
                          <ChevronRight className="h-4 w-4 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </table>
            </div>
          </Card>

          {/* Mobile cards */}
          <ul className={cn('space-y-2 transition-opacity md:hidden', list.isFetching && 'opacity-70')}>
            {sorted.map((o) => {
              const c = customerOf(o);
              return (
                <li key={o._id}>
                  <Link to={`/admin/orders/${o._id}`} className="block rounded-xl border bg-card p-3.5 shadow-card transition-shadow active:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-semibold">{o.orderNumber}</div>
                        <div className="truncate text-sm">{c.name}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-semibold tabular-nums">{formatMoney(o.totals?.total, o.currency)}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">{formatDate(o.createdAt)}</div>
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <OrderStatusBadge status={o.status} />
                      <PaymentBadge status={o.paymentStatus} />
                      {o.productionReady && (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-forest">
                          <CheckCircle2 className="h-3 w-3" /> ready
                        </span>
                      )}
                      <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                        {o.itemCount} item{o.itemCount === 1 ? '' : 's'}
                        {o.archivedAt ? ' · archived' : ''}
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
          <Pagination meta={list.data?.meta} onPage={(p) => set({ page: String(p) })} />
        </>
      )}
    </div>
  );
}

function ReadyIcon({ ready }: { ready: boolean }) {
  return ready ? (
    <Tooltip content="All proofs approved - production ready">
      <span className="inline-flex" aria-label="Production ready" role="img">
        <CheckCircle2 className="h-4 w-4 text-forest" />
      </span>
    </Tooltip>
  ) : (
    <Tooltip content="Locked until every item has an approved proof">
      <span className="inline-flex" aria-label="Not production ready" role="img">
        <Lock className="h-4 w-4 text-ink-300" />
      </span>
    </Tooltip>
  );
}

function OrdersSkeleton() {
  return (
    <>
      <Card className="hidden md:block" aria-busy="true">
        <div className="h-10 border-b bg-paper-50" />
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 border-b px-3 py-3 last:border-0">
            <div className="w-28 space-y-1.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-2.5 w-12" />
            </div>
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-2.5 w-44" />
            </div>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-5 w-14 rounded-full" />
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="h-4 w-4 rounded-full" />
            <Skeleton className="h-3.5 w-20" />
          </div>
        ))}
      </Card>
      <div className="space-y-2 md:hidden" aria-busy="true">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-[92px] rounded-xl" />
        ))}
      </div>
    </>
  );
}
