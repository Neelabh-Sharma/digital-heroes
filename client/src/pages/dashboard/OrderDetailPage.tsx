/**
 * Customer order detail: pipeline, items (config, artwork preview, proof state), server price breakdown,
 * status history, invoice, and actions - pay now / cancel (QUOTE), reorder, revise artwork.
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, CreditCard, Download, MessageSquareWarning, PenTool, Repeat } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState, PageHeader } from '@/components/common/PageHeader';
import { OrderStatusBadge, PaymentBadge, PipelineTracker } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { errorMessage, get, post } from '@/services/api';
import { formatDate } from '@/lib/utils';
import type { Order, OrderItem } from '@/types/api';
import { ConfirmDialog, Panel, Spec } from '@/components/dashboard/ui';
import { openSignedUrl, qk, startCheckout } from '@/components/dashboard/lib';
import { OrderItemCard, PriceBreakdown, StatusTimeline } from '@/components/orders/OrderParts';
import { ReviseArtworkDialog } from '@/components/orders/ReviseArtworkDialog';

export default function OrderDetailPage() {
  const { orderId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: qk.order(orderId), queryFn: () => get<Order>(`/orders/${orderId}`), enabled: !!orderId });
  const order = q.data;

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmReorder, setConfirmReorder] = useState(false);
  const [paying, setPaying] = useState(false);
  const [revise, setRevise] = useState<OrderItem | null>(null);

  const cancel = useMutation({
    mutationFn: () => post<Order>(`/orders/${orderId}/cancel`),
    onSuccess: () => {
      toast.success('Order cancelled');
      setConfirmCancel(false);
      qc.invalidateQueries({ queryKey: qk.orders });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not cancel order')),
  });

  const reorder = useMutation({
    mutationFn: () => post<Order>(`/orders/${orderId}/reorder`),
    onSuccess: async (newOrder) => {
      setConfirmReorder(false);
      qc.invalidateQueries({ queryKey: qk.orders });
      toast.success(`Reorder ${newOrder.orderNumber} created`, { description: 'Taking you to secure payment…' });
      const redirecting = await startCheckout(newOrder._id);
      if (!redirecting) navigate(`/dashboard/orders/${newOrder._id}`);
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not create reorder')),
  });

  async function payNow() {
    setPaying(true);
    const redirecting = await startCheckout(orderId);
    if (!redirecting) setPaying(false);
  }

  if (q.isLoading) return <DetailSkeleton />;
  if (q.isError || !order) return <ErrorState message={errorMessage(q.error, 'Order not found')} onRetry={() => q.refetch()} />;

  const isQuote = order.status === 'QUOTE';
  const canPay = isQuote && order.paymentStatus !== 'paid' && order.paymentStatus !== 'pending';
  const canReorder = !isQuote && order.status !== 'CANCELLED';
  const items = [...(order.items ?? [])].sort((a, b) => a.lineNumber - b.lineNumber);
  const changesRequested = items.filter((i) => i.proofState === 'changes_requested');
  const awaiting = items.filter((i) => i.proofState === 'pending' && i.proof);

  return (
    <div className="space-y-6">
      <Link to="/dashboard/orders" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-600 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> All orders
      </Link>
      <PageHeader
        eyebrow={`Order · placed ${formatDate(order.createdAt)}`}
        title={order.orderNumber}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={order.status} />
            <PaymentBadge status={order.paymentStatus} />
            {order.reorderOf && <span className="font-mono text-[11px] uppercase text-muted-foreground">Reorder</span>}
          </span>
        }
        actions={
          <>
            {order.invoice && (
              <Button variant="outline" size="sm" onClick={() => openSignedUrl(() => get<{ url: string }>(`/invoices/${order.invoice!._id}/download`), 'invoice')}>
                <Download /> Invoice {order.invoice.invoiceNumber}
              </Button>
            )}
            {isQuote && (
              <Button variant="outline" size="sm" onClick={() => setConfirmCancel(true)}>
                <Ban /> Cancel quote
              </Button>
            )}
            {canReorder && (
              <Button variant="outline" size="sm" onClick={() => setConfirmReorder(true)}>
                <Repeat /> Reorder
              </Button>
            )}
            {canPay && (
              <Button size="sm" onClick={payNow} loading={paying}>
                <CreditCard /> Pay now
              </Button>
            )}
          </>
        }
      />

      {order.status !== 'CANCELLED' && (
        <Panel bodyClassName="py-5">
          <PipelineTracker status={order.status} />
          {isQuote && <p className="mt-4 text-sm text-muted-foreground">This order is a saved quote. Production starts once payment is confirmed by our payment provider.</p>}
        </Panel>
      )}

      {changesRequested.length > 0 && (
        <div className="flex flex-wrap items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <MessageSquareWarning className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Changes requested on {changesRequested.length === 1 ? `line ${changesRequested[0].lineNumber}` : `${changesRequested.length} lines`}</p>
            <p className="mt-0.5">Our studio will send a revised proof, or you can supply new artwork yourself using “Revise artwork”.</p>
          </div>
        </div>
      )}
      {awaiting.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-copper/30 bg-copper-100/60 p-4 text-sm text-copper-700">
          <span className="min-w-0 flex-1 font-medium">
            {awaiting.length} proof{awaiting.length === 1 ? '' : 's'} waiting for your approval.
          </span>
          <Button asChild size="sm">
            <Link to={`/dashboard/proofs/${awaiting[0].proof}`}>Review proof</Link>
          </Button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <h2 className="eyebrow">Items · {items.length}</h2>
          {items.map((item) => (
            <OrderItemCard
              key={item._id}
              item={item}
              currency={order.currency}
              proofHref={item.proof ? `/dashboard/proofs/${item.proof}` : undefined}
              actions={
                item.proofState === 'changes_requested' ? (
                  <Button size="sm" onClick={() => setRevise(item)}>
                    <PenTool /> Revise artwork
                  </Button>
                ) : item.proofState === 'pending' && order.status !== 'CANCELLED' ? (
                  <Button size="sm" variant="ghost" onClick={() => setRevise(item)}>
                    <PenTool /> Replace artwork
                  </Button>
                ) : undefined
              }
            />
          ))}
          {!items.length && <p className="text-sm text-muted-foreground">No items on this order.</p>}
        </div>

        <aside className="min-w-0 space-y-4">
          <Panel title="Price breakdown">
            <PriceBreakdown order={order} />
          </Panel>
          <Panel title="Delivery details">
            <dl className="grid gap-3">
              <Spec label="Name">{order.customerDetails?.name}</Spec>
              <Spec label="Email">{order.customerDetails?.email}</Spec>
              {order.customerDetails?.phone && <Spec label="Phone">{order.customerDetails.phone}</Spec>}
              {order.customerDetails?.company && <Spec label="Company">{order.customerDetails.company}</Spec>}
              <Spec label="Address">
                {[order.customerDetails?.address?.line1, order.customerDetails?.address?.line2, order.customerDetails?.address?.city, order.customerDetails?.address?.state, order.customerDetails?.address?.postalCode, order.customerDetails?.address?.country]
                  .filter(Boolean)
                  .join(', ') || '-'}
              </Spec>
              {order.notes && <Spec label="Notes">{order.notes}</Spec>}
            </dl>
          </Panel>
          <Panel title="Status history">
            <StatusTimeline history={order.statusHistory} />
          </Panel>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={`Cancel ${order.orderNumber}?`}
        description="This quote will be cancelled and cannot be paid afterwards. You can always start a new order."
        confirmLabel="Cancel quote"
        destructive
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
      />
      <ConfirmDialog
        open={confirmReorder}
        onOpenChange={setConfirmReorder}
        title={`Reorder ${order.orderNumber}`}
        description={
          <span className="block space-y-2">
            <span className="block">We will create a new order with the same configuration and your approved artwork, re-priced at today's rates, then take you to secure payment.</span>
            <span className="block">Approved proofs carry over, so production can start as soon as payment clears.</span>
          </span>
        }
        confirmLabel="Create reorder & pay"
        loading={reorder.isPending}
        onConfirm={() => reorder.mutate()}
      />
      {revise && <ReviseArtworkDialog open={!!revise} onOpenChange={(o) => !o && setRevise(null)} orderId={order._id} item={revise} />}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-20 rounded-xl" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}
