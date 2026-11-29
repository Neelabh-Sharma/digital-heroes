import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { OrderStatusBadge, PaymentBadge } from '@/components/common/StatusBadge';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import type { Order, Proof } from '@/types/api';
import { fetchPage, qk, refId, titleCaseSlug } from '@/components/dashboard/lib';
import { OrderPipeline } from './OrderPipeline';

/** Quote the customer still has to pay. */
export const needsPayment = (o: Pick<Order, 'status' | 'paymentStatus'>) => o.status === 'QUOTE' && o.paymentStatus !== 'paid' && o.paymentStatus !== 'pending';

/**
 * Ids of orders with at least one proof awaiting the customer's approval.
 * Order status alone is not enough: an order stays in PROOF after approval until the studio starts production.
 */
export function useAwaitingProofOrders() {
  const q = useQuery({
    queryKey: [...qk.proofs, 'awaiting-orders'],
    queryFn: () => fetchPage<Proof>('/proofs', { status: 'awaiting_customer', limit: 50 }),
    staleTime: 30_000,
  });
  return useMemo(() => new Set((q.data?.data ?? []).map((p) => refId(p.order)).filter(Boolean) as string[]), [q.data]);
}

/** Compact order card (customer lists, mobile): number, status, pipeline, total. */
export function OrderSummaryCard({ order, to, className, awaitingProof }: { order: Order; to: string; className?: string; awaitingProof?: boolean }) {
  const attention = !!awaitingProof || needsPayment(order);
  return (
    <Link
      to={to}
      className={cn(
        'group block rounded-xl border bg-card p-4 shadow-card transition-shadow hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        attention && 'border-copper/40',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold">{order.orderNumber}</span>
            <OrderStatusBadge status={order.status} />
            <PaymentBadge status={order.paymentStatus} />
          </div>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {order.itemCount} item{order.itemCount === 1 ? '' : 's'}
            {order.categorySlugs?.length ? ` · ${order.categorySlugs.map(titleCaseSlug).join(', ')}` : ''} · {formatDate(order.createdAt)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="font-display text-base font-bold tabular-nums">{formatMoney(order.totals?.total, order.currency)}</span>
          <ChevronRight className="h-4 w-4 text-ink-300 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden />
        </div>
      </div>
      {order.status !== 'CANCELLED' && <OrderPipeline status={order.status} variant="compact" attention={attention} className="mt-3" />}
    </Link>
  );
}
