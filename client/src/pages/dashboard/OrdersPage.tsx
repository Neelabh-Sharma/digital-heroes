/** Customer order history: active vs past tabs, status + payment filters, pagination. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Package } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/misc';
import { errorMessage } from '@/services/api';
import type { OrderStatus, PaymentStatus } from '@/types/api';
import { ACTIVE_STATUSES, ALL_STATUSES, PAST_STATUSES, STATUS_LABEL, qk } from '@/components/dashboard/lib';
import { NativeSelect, Pagination } from '@/components/dashboard/ui';
import { fetchOrders } from '@/components/orders/orderQueries';
import { OrderSummaryCard } from '@/components/orders/OrderSummaryCard';

type Scope = 'active' | 'past' | 'all';
const SCOPE_STATUSES: Record<Scope, OrderStatus[]> = { active: ACTIVE_STATUSES, past: PAST_STATUSES, all: ALL_STATUSES };

export default function OrdersPage() {
  const [scope, setScope] = useState<Scope>('active');
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [payment, setPayment] = useState<PaymentStatus | ''>('');
  const [page, setPage] = useState(1);

  const statuses = status ? [status] : scope === 'all' ? [] : SCOPE_STATUSES[scope];
  const q = useQuery({
    queryKey: [...qk.orders, 'mine', { scope, status, payment, page }],
    queryFn: () => fetchOrders({ page, limit: 10, statuses, paymentStatus: payment }),
    placeholderData: keepPreviousData,
  });

  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <div>
      <PageHeader
        eyebrow="Orders"
        title="Your orders"
        description="Track every job from quote to dispatch. Prices shown are the server-confirmed totals."
        actions={
          <Button asChild>
            <Link to="/products">Start a new order</Link>
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={scope} onValueChange={(v) => reset(() => { setScope(v as Scope); setStatus(''); })}>
          <TabsList>
            <TabsTrigger value="active">Active</TabsTrigger>
            <TabsTrigger value="past">Past</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="grid grid-cols-2 gap-2 sm:w-[360px]">
          <NativeSelect aria-label="Filter by status" value={status} onChange={(e) => reset(() => setStatus(e.target.value as OrderStatus | ''))}>
            <option value="">Any status</option>
            {SCOPE_STATUSES[scope].map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect aria-label="Filter by payment" value={payment} onChange={(e) => reset(() => setPayment(e.target.value as PaymentStatus | ''))}>
            <option value="">Any payment</option>
            <option value="unpaid">Unpaid</option>
            <option value="pending">Pending</option>
            <option value="paid">Paid</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
          </NativeSelect>
        </div>
      </div>

      {q.isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title={scope === 'active' ? 'No active orders' : 'No orders found'}
          description={status || payment ? 'Try clearing the filters.' : 'When you place an order it will appear here with live production tracking.'}
          action={
            <Button asChild variant="outline">
              <Link to="/products">Browse products</Link>
            </Button>
          }
        />
      ) : (
        <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''}>
          <div className="space-y-3">
            {q.data.data.map((o) => (
              <OrderSummaryCard key={o._id} order={o} to={`/dashboard/orders/${o._id}`} />
            ))}
          </div>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </div>
      )}
    </div>
  );
}
