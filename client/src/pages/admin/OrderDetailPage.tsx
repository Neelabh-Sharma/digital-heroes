/**
 * Admin order detail: customer, items (config, artwork, proof, CSV job), pipeline + status control,
 * production panel (locked/unlocked, generate, secure downloads), archive, invoice, status history.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, ArrowLeft, Ban, Download, ExternalLink, Lock, LockOpen, Mail, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState, PageHeader } from '@/components/common/PageHeader';
import { OrderStatusBadge, PaymentBadge, PipelineTracker } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { errorMessage, get, post } from '@/services/api';
import { cn, formatDate } from '@/lib/utils';
import type { Order } from '@/types/api';
import { ConfirmDialog, Panel, Spec } from '@/components/dashboard/ui';
import { customerOf, openSignedUrl, qk } from '@/components/dashboard/lib';
import { OrderItemCard, PriceBreakdown, StatusTimeline } from '@/components/orders/OrderParts';
import { StatusUpdateControl } from '@/components/admin/StatusUpdateControl';
import { ProductionPanel } from '@/components/admin/ProductionPanel';
import { CsvJobPanel } from '@/components/admin/CsvJobPanel';

export default function AdminOrderDetailPage() {
  const { orderId = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: qk.order(orderId), queryFn: () => get<Order>(`/orders/${orderId}`), enabled: !!orderId });
  const [confirmArchive, setConfirmArchive] = useState(false);

  const archive = useMutation({
    mutationFn: (unarchive: boolean) => post(`/admin/orders/${orderId}/${unarchive ? 'unarchive' : 'archive'}`),
    onSuccess: (_r, unarchive) => {
      toast.success(unarchive ? 'Order restored from archive' : 'Order archived');
      setConfirmArchive(false);
      qc.invalidateQueries({ queryKey: qk.orders });
      qc.invalidateQueries({ queryKey: qk.admin });
    },
    onError: (e) => toast.error(errorMessage(e, 'Archive action failed')),
  });

  if (q.isLoading)
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-20 rounded-xl" />
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Skeleton className="h-96 rounded-xl" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      </div>
    );
  if (q.isError || !q.data) return <ErrorState message={errorMessage(q.error, 'Order not found')} onRetry={() => q.refetch()} />;

  const order = q.data;
  const c = customerOf(order);
  const items = [...(order.items ?? [])].sort((a, b) => a.lineNumber - b.lineNumber);
  const canArchive = !order.archivedAt && (order.status === 'COMPLETED' || order.status === 'CANCELLED');
  const addr = order.customerDetails?.address;
  const approved = items.filter((i) => i.proofState === 'approved').length;
  const cancelNote = order.status === 'CANCELLED' ? [...(order.statusHistory ?? [])].reverse().find((h) => h.to === 'CANCELLED')?.note : undefined;

  return (
    <div className="space-y-6">
      <Link to="/admin/orders" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-600 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Orders
      </Link>
      <PageHeader
        eyebrow={`Job · created ${formatDate(order.createdAt, true)}`}
        title={order.orderNumber}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={order.status} />
            <PaymentBadge status={order.paymentStatus} />
            {order.productionReady && <span className="font-mono text-[11px] uppercase text-forest">production ready</span>}
            {order.archivedAt && <span className="font-mono text-[11px] uppercase text-muted-foreground">archived {formatDate(order.archivedAt)}</span>}
            {order.reorderOf && (
              <Link to={`/admin/orders/${order.reorderOf}`} className="font-mono text-[11px] uppercase text-copper-700 hover:underline">
                reorder of previous job
              </Link>
            )}
          </span>
        }
        actions={
          <>
            {order.invoice && (
              <Button variant="outline" size="sm" onClick={() => openSignedUrl(() => get<{ url: string }>(`/invoices/${order.invoice!._id}/download`), 'invoice')}>
                <Download /> {order.invoice.invoiceNumber}
              </Button>
            )}
            {order.archivedAt ? (
              <Button variant="outline" size="sm" loading={archive.isPending} onClick={() => archive.mutate(true)}>
                <ArchiveRestore /> Unarchive
              </Button>
            ) : (
              canArchive && (
                <Button variant="outline" size="sm" onClick={() => setConfirmArchive(true)}>
                  <Archive /> Archive
                </Button>
              )
            )}
          </>
        }
      />

      {order.status === 'CANCELLED' ? (
        <div role="status" className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <Ban className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">This order was cancelled</p>
            <p className="text-xs text-red-700/90">{cancelNote ?? 'No further pipeline moves are possible. See status history for details.'}</p>
          </div>
        </div>
      ) : (
        <Panel bodyClassName="py-5">
          <PipelineTracker status={order.status} />
        </Panel>
      )}

      {/* Mobile: the pipeline control comes before the items; xl: it heads the right column. */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:grid-rows-[auto_1fr]">
        <div className="min-w-0 xl:col-start-2 xl:row-start-1">
          <Panel
            title="Pipeline control"
            eyebrow="Status"
            action={
              items.length > 0 ? (
                <span className={cn('inline-flex items-center gap-1 font-mono text-[11px]', approved === items.length ? 'text-forest' : 'text-muted-foreground')}>
                  {approved === items.length ? <LockOpen className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                  {approved}/{items.length} proofs approved
                </span>
              ) : undefined
            }
          >
            <StatusUpdateControl key={order.status} order={order} />
          </Panel>
        </div>

        <div className="min-w-0 space-y-6 xl:col-start-1 xl:row-span-2 xl:row-start-1">
          <section className="space-y-4" aria-labelledby="items-heading">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="items-heading" className="eyebrow">
                Items · {items.length}
              </h2>
              {items.length > 0 && (
                <div className="flex min-w-[160px] items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div className="h-full rounded-full bg-forest transition-[width] duration-500" style={{ width: `${(approved / items.length) * 100}%` }} />
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {approved}/{items.length} approved
                  </span>
                </div>
              )}
            </div>
            {items.map((item) => (
              <OrderItemCard
                key={item._id}
                item={item}
                currency={order.currency}
                proofHref={item.proof ? `/admin/proofs/${item.proof}` : undefined}
                footer={item.csvJob ? <CsvJobPanel jobId={item.csvJob} proofApproved={item.proofState === 'approved'} /> : undefined}
                actions={
                  item.design ? (
                    <span className="font-mono text-[10px] text-muted-foreground" title={item.design}>
                      design …{item.design.slice(-6)}
                    </span>
                  ) : item.artworkFiles?.length ? (
                    <span className="font-mono text-[10px] text-muted-foreground">{item.artworkFiles.length} file(s)</span>
                  ) : undefined
                }
              />
            ))}
          </section>

          <Panel title="Production files" eyebrow="Print-ready output">
            <ProductionPanel orderId={order._id} />
          </Panel>
        </div>

        <aside className="min-w-0 space-y-4 xl:col-start-2 xl:row-start-2 xl:self-start">
          <Panel
            title="Customer"
            action={
              c.id ? (
                <Link to={`/admin/orders?customer=${c.id}`} className="text-xs font-semibold text-copper-700 hover:underline">
                  Their orders
                </Link>
              ) : undefined
            }
          >
            <dl className="grid gap-3">
              <Spec label="Name">{order.customerDetails?.name ?? c.name}</Spec>
              <Spec label="Email">
                <a href={`mailto:${order.customerDetails?.email ?? c.email}`} className="inline-flex items-center gap-1 hover:text-copper-700">
                  <Mail className="h-3.5 w-3.5" /> {order.customerDetails?.email ?? c.email}
                </a>
              </Spec>
              {order.customerDetails?.phone && (
                <Spec label="Phone">
                  <a href={`tel:${order.customerDetails.phone}`} className="inline-flex items-center gap-1 hover:text-copper-700">
                    <Phone className="h-3.5 w-3.5" /> {order.customerDetails.phone}
                  </a>
                </Spec>
              )}
              {order.customerDetails?.company && <Spec label="Company">{order.customerDetails.company}</Spec>}
              <Spec label="Ship to">{[addr?.line1, addr?.line2, addr?.city, addr?.state, addr?.postalCode, addr?.country].filter(Boolean).join(', ') || '-'}</Spec>
              {order.notes && <Spec label="Customer notes">{order.notes}</Spec>}
            </dl>
          </Panel>
          <Panel title="Totals">
            <PriceBreakdown order={order} />
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t pt-4">
              <Spec label="Paid at">{formatDate(order.paidAt, true)}</Spec>
              <Spec label="Completed">{formatDate(order.completedAt, true)}</Spec>
            </dl>
          </Panel>
          <Panel title="Proofs">
            {items.some((i) => i.proof) ? (
              <ul className="space-y-2">
                {items
                  .filter((i) => i.proof)
                  .map((i) => (
                    <li key={i._id}>
                      <Link to={`/admin/proofs/${i.proof}`} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm hover:border-ink-300">
                        <span className="min-w-0 truncate">
                          L{i.lineNumber} · {i.productSnapshot.name}
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-ink-300" />
                      </Link>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No proofs issued yet{order.status === 'QUOTE' ? ' - proofs are issued after payment.' : '.'}</p>
            )}
          </Panel>
          <Panel title="Status history">
            <StatusTimeline history={order.statusHistory} />
          </Panel>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        title={`Archive ${order.orderNumber}?`}
        description="Archived jobs are hidden from the default job list but remain searchable with the “Archived only” filter and can be restored."
        confirmLabel="Archive"
        loading={archive.isPending}
        onConfirm={() => archive.mutate(false)}
      />
    </div>
  );
}
