import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { OrderStatusBadge, PaymentBadge, PipelineTracker } from '@/components/common/StatusBadge';
import { formatDate, formatMoney } from '@/lib/utils';
import type { Order } from '@/types/api';
import { titleCaseSlug } from '@/components/dashboard/lib';

/** Compact order card (customer lists): number, status, pipeline, total. */
export function OrderSummaryCard({ order, to }: { order: Order; to: string }) {
  return (
    <Link to={to} className="group block rounded-xl border bg-card p-4 shadow-card transition-shadow hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <div className="flex flex-wrap items-start justify-between gap-2">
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
        <div className="flex items-center gap-1">
          <span className="font-display text-base font-bold tabular-nums">{formatMoney(order.totals?.total, order.currency)}</span>
          <ChevronRight className="h-4 w-4 text-ink-300 transition-transform group-hover:translate-x-0.5" />
        </div>
      </div>
      {order.status !== 'CANCELLED' && (
        <div className="mt-3">
          <PipelineTracker status={order.status} compact />
        </div>
      )}
    </Link>
  );
}
