/**
 * Customer order history: active / past / all tabs, status + payment filters, pagination.
 * Desktop: readable table with a mini pipeline per row. Mobile: cards. Scope is kept in the URL (?scope=past)
 * so quick links and the back button land on the same view.
 */
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronRight, Package, Plus, X } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { OrderStatusBadge, PaymentBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/misc';
import { errorMessage } from '@/services/api';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import type { Order, OrderStatus, PaymentStatus } from '@/types/api';
import { ACTIVE_STATUSES, ALL_STATUSES, PAST_STATUSES, STATUS_LABEL, qk, titleCaseSlug } from '@/components/dashboard/lib';
import { NativeSelect, Pagination } from '@/components/dashboard/ui';
import { fetchOrders } from '@/components/orders/orderQueries';
import { OrderSummaryCard, needsPayment, useAwaitingProofOrders } from '@/components/orders/OrderSummaryCard';
import { OrderPipeline } from '@/components/orders/OrderPipeline';

type Scope = 'active' | 'past' | 'all';
const SCOPE_STATUSES: Record<Scope, OrderStatus[]> = { active: ACTIVE_STATUSES, past: PAST_STATUSES, all: ALL_STATUSES };
const isScope = (v: string | null): v is Scope => v === 'active' || v === 'past' || v === 'all';

export default function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const scope: Scope = isScope(params.get('scope')) ? (params.get('scope') as Scope) : 'active';
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [payment, setPayment] = useState<PaymentStatus | ''>('');
  const [page, setPage] = useState(1);

  const statuses = status ? [status] : scope === 'all' ? [] : SCOPE_STATUSES[scope];
  const q = useQuery({
    queryKey: [...qk.orders, 'mine', { scope, status, payment, page }],
    queryFn: () => fetchOrders({ page, limit: 10, statuses, paymentStatus: payment }),
    placeholderData: keepPreviousData,
  });

  const filtered = !!(status || payment);
  const awaitingOrders = useAwaitingProofOrders();
  const setScope = (s: Scope) => {
    setStatus('');
    setPage(1);
    setParams(s === 'active' ? {} : { scope: s }, { replace: true });
  };
  const clearFilters = () => {
    setStatus('');
    setPayment('');
    setPage(1);
  };

  return (
    <div>
      <PageHeader
        eyebrow="Orders"
        title="Your orders"
        description="Track every job from quote to dispatch. Prices are the server-confirmed totals."
        actions={
          <Button asChild>
            <Link to="/products">
              <Plus /> New order
            </Link>
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Tabs value={scope} onValueChange={(v) => setScope(v as Scope)}>
          <TabsList>
            <TabsTrigger value="active">Active</TabsTrigger>
            <TabsTrigger value="past">Past</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap items-center gap-2">
          <div className="grid flex-1 grid-cols-2 gap-2 md:w-[360px] md:flex-none">
            <NativeSelect
              aria-label="Filter by status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as OrderStatus | '');
                setPage(1);
              }}
            >
              <option value="">Any status</option>
              {SCOPE_STATUSES[scope].map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label="Filter by payment"
              value={payment}
              onChange={(e) => {
                setPayment(e.target.value as PaymentStatus | '');
                setPage(1);
              }}
            >
              <option value="">Any payment</option>
              <option value="unpaid">Unpaid</option>
              <option value="pending">Pending</option>
              <option value="paid">Paid</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
            </NativeSelect>
          </div>
          {filtered && (
            <Button variant="ghost" size="sm" className="h-10" onClick={clearFilters}>
              <X /> Clear
            </Button>
          )}
        </div>
      </div>

      {q.isLoading ? (
        <OrdersSkeleton />
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title={filtered ? 'No orders match these filters' : scope === 'active' ? 'No active orders' : scope === 'past' ? 'No past orders yet' : 'No orders yet'}
          description={
            filtered
              ? 'Try a different status or payment filter.'
              : scope === 'active'
                ? 'Nothing is in progress right now. Start a new job and track it here from quote to dispatch.'
                : 'Completed and cancelled orders show up here, ready to reorder.'
          }
          action={
            filtered ? (
              <Button variant="outline" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button asChild variant="outline">
                <Link to="/products">Browse products</Link>
              </Button>
            )
          }
        />
      ) : (
        <div className={cn('transition-opacity', q.isFetching && !q.isLoading && 'opacity-70')} aria-busy={q.isFetching}>
          {/* Mobile / tablet: cards */}
          <div className="space-y-3 md:hidden">
            {q.data.data.map((o) => (
              <OrderSummaryCard key={o._id} order={o} to={`/dashboard/orders/${o._id}`} awaitingProof={awaitingOrders.has(o._id)} />
            ))}
          </div>
          {/* Desktop: table */}
          <Card className="hidden overflow-hidden md:block">
            <OrdersTable orders={q.data.data} awaitingOrders={awaitingOrders} />
          </Card>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

function OrdersTable({ orders, awaitingOrders }: { orders: Order[]; awaitingOrders: Set<string> }) {
  const navigate = useNavigate();
  return (
    <table className="w-full text-sm">
      <thead className="border-b bg-paper-50">
        <tr className="text-left">
          <th scope="col" className="h-10 px-4 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-ink-400">Order</th>
          <th scope="col" className="h-10 px-3 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-ink-400">Status</th>
          <th scope="col" className="hidden h-10 w-[34%] px-3 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-ink-400 lg:table-cell">Progress</th>
          <th scope="col" className="h-10 px-3 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-ink-400">Payment</th>
          <th scope="col" className="h-10 px-3 text-right font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-ink-400">Total</th>
          <th scope="col" className="h-10 w-10 px-2">
            <span className="sr-only">Open</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {orders.map((o) => {
          const href = `/dashboard/orders/${o._id}`;
          const awaitingProof = awaitingOrders.has(o._id);
          const attention = awaitingProof || needsPayment(o);
          return (
            <tr
              key={o._id}
              onClick={(e) => {
                // Whole row is clickable; the order-number link keeps keyboard / middle-click semantics.
                if ((e.target as HTMLElement).closest('a,button')) return;
                navigate(href);
              }}
              className={cn('cursor-pointer border-b transition-colors last:border-0 hover:bg-paper-50', attention && 'bg-copper-100/25')}
            >
              <td className="px-4 py-3.5 align-middle">
                <Link to={href} className="rounded font-mono text-sm font-semibold hover:text-copper-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {o.orderNumber}
                </Link>
                <div className="mt-0.5 max-w-[260px] truncate text-xs text-muted-foreground">
                  {o.itemCount} item{o.itemCount === 1 ? '' : 's'}
                  {o.categorySlugs?.length ? ` · ${o.categorySlugs.map(titleCaseSlug).join(', ')}` : ''} · {formatDate(o.createdAt)}
                </div>
              </td>
              <td className="px-3 py-3.5 align-middle">
                <div className="flex flex-col items-start gap-1">
                  <OrderStatusBadge status={o.status} />
                  {attention && <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-copper-700">{awaitingProof ? 'Needs approval' : 'Pay to start'}</span>}
                </div>
              </td>
              <td className="hidden px-3 py-3.5 align-middle lg:table-cell">{o.status !== 'CANCELLED' ? <OrderPipeline status={o.status} variant="compact" attention={attention} hint={false} /> : <span className="text-xs text-muted-foreground">-</span>}</td>
              <td className="px-3 py-3.5 align-middle">
                <PaymentBadge status={o.paymentStatus} />
              </td>
              <td className="whitespace-nowrap px-3 py-3.5 text-right align-middle font-display text-base font-bold tabular-nums">{formatMoney(o.totals?.total, o.currency)}</td>
              <td className="px-2 py-3.5 align-middle">
                <ChevronRight className="h-4 w-4 text-ink-300" aria-hidden />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function OrdersSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading orders">
      <div className="space-y-3 md:hidden">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[124px] rounded-xl" />
        ))}
      </div>
      <Card className="hidden overflow-hidden md:block">
        <div className="h-10 border-b bg-paper-50" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-4 border-b px-4 py-4 last:border-0">
            <div className="w-44 space-y-1.5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-40" />
            </div>
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="hidden h-6 flex-1 lg:block" />
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="ml-auto h-5 w-20" />
          </div>
        ))}
      </Card>
    </div>
  );
}
