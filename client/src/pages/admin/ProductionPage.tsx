/**
 * Production queue as a kanban: ARTWORK -> PROOF -> PRODUCTION.
 * PROOF/PRODUCTION come from GET /production/queue (with readiness flags); ARTWORK jobs come from
 * GET /orders?status=ARTWORK unless the queue already includes them.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Factory, Lock, LockOpen, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState, PageHeader } from '@/components/common/PageHeader';
import { ProofBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Badge, Skeleton } from '@/components/ui/card';
import { errorMessage, get, patch, post } from '@/services/api';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import type { OrderStatus } from '@/types/api';
import { customerOf, qk } from '@/components/dashboard/lib';
import { ConfirmDialog } from '@/components/dashboard/ui';
import { normaliseQueue, type QueueCard } from '@/components/admin/adminTypes';
import { fetchOrders } from '@/components/orders/orderQueries';

const COLUMNS: { status: OrderStatus; title: string; hint: string }[] = [
  { status: 'ARTWORK', title: 'Artwork', hint: 'Preparing / revising artwork' },
  { status: 'PROOF', title: 'Proof', hint: 'Waiting for customer approval' },
  { status: 'PRODUCTION', title: 'Production', hint: 'Printing & finishing' },
];

export default function AdminProductionPage() {
  const qc = useQueryClient();
  const [completeTarget, setCompleteTarget] = useState<QueueCard | null>(null);
  const queue = useQuery({ queryKey: [...qk.production, 'queue'], queryFn: () => get<unknown>('/production/queue'), refetchInterval: 30_000, select: normaliseQueue });
  const artwork = useQuery({
    queryKey: [...qk.orders, 'admin', 'artwork-column'],
    queryFn: () => fetchOrders({ statuses: ['ARTWORK'], limit: 50 }),
    refetchInterval: 30_000,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: qk.production });
    qc.invalidateQueries({ queryKey: qk.orders });
    qc.invalidateQueries({ queryKey: qk.admin });
  };
  const move = useMutation({
    mutationFn: ({ id, to }: { id: string; to: OrderStatus }) => patch(`/admin/orders/${id}/status`, { to }),
    onSuccess: (_r, v) => {
      toast.success(`Moved to ${v.to.toLowerCase()}`);
      setCompleteTarget(null);
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e, 'Move refused')),
  });
  const generate = useMutation({
    mutationFn: (id: string) => post(`/production/orders/${id}/generate`),
    onSuccess: () => {
      toast.success('Generating production files');
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not generate files')),
  });

  const cards = queue.data ?? [];
  const queueHasArtwork = cards.some((c) => c.status === 'ARTWORK');
  const artworkCards: QueueCard[] = queueHasArtwork
    ? []
    : (artwork.data?.data ?? []).map((o) => ({
        orderId: o._id,
        orderNumber: o.orderNumber,
        status: o.status,
        customerName: customerOf(o).name,
        productionReady: o.productionReady,
        createdAt: o.paidAt ?? o.createdAt,
        total: o.totals?.total,
        currency: o.currency,
        items: [],
      }));
  const all = [...cards, ...artworkCards];

  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Production queue"
        description="Every paid job from artwork to the press. Production unlocks only when every item has an approved proof."
        actions={
          <Button variant="outline" size="sm" onClick={() => invalidate()}>
            <RefreshCw className={queue.isFetching ? 'animate-spin' : ''} /> Refresh
          </Button>
        }
      />
      {queue.isError && <ErrorState message={errorMessage(queue.error, 'Could not load production queue')} onRetry={() => queue.refetch()} />}

      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        <div className="grid min-w-[840px] grid-cols-3 gap-4">
          {COLUMNS.map((col) => {
            const list = all.filter((c) => c.status === col.status);
            const loading = col.status === 'ARTWORK' && !queueHasArtwork ? artwork.isLoading : queue.isLoading;
            return (
              <section key={col.status} className="flex min-w-0 flex-col rounded-xl border bg-paper-50">
                <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
                  <div>
                    <h2 className="font-display text-sm font-semibold">{col.title}</h2>
                    <p className="text-[11px] text-muted-foreground">{col.hint}</p>
                  </div>
                  <span className="rounded-full bg-ink px-2 py-0.5 font-mono text-[11px] text-paper">{list.length}</span>
                </header>
                <div className="flex-1 space-y-3 p-3">
                  {loading ? (
                    [0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)
                  ) : !list.length ? (
                    <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">Nothing here.</p>
                  ) : (
                    list.map((card) => (
                      <article key={card.orderId} className={cn('rounded-lg border bg-card p-3 shadow-sm', card.productionReady && card.status === 'PROOF' && 'border-forest/50 ring-1 ring-forest/30')}>
                        <div className="flex items-start justify-between gap-2">
                          <Link to={`/admin/orders/${card.orderId}`} className="font-mono text-xs font-semibold hover:text-copper-700">
                            {card.orderNumber}
                          </Link>
                          {card.productionReady ? (
                            <Badge variant="forest">
                              <LockOpen className="h-3 w-3" /> Ready
                            </Badge>
                          ) : (
                            <Badge variant="muted">
                              <Lock className="h-3 w-3" /> Locked
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 truncate text-sm">{card.customerName ?? '-'}</p>
                        <p className="font-mono text-[10px] text-muted-foreground">
                          {formatDate(card.createdAt)}
                          {card.total != null ? ` Â· ${formatMoney(card.total, card.currency)}` : ''}
                        </p>
                        {card.items.length > 0 && (
                          <ul className="mt-2 space-y-1 border-t pt-2">
                            {card.items.map((i) => (
                              <li key={i.id} className="flex items-center gap-2 text-xs">
                                <span className="font-mono text-[10px] text-muted-foreground">L{i.lineNumber ?? '?'}</span>
                                <span className="min-w-0 flex-1 truncate">{i.productName}</span>
                                {i.proofState && <ProofBadge state={i.proofState} />}
                                {i.fileCount != null && i.fileCount > 0 && <span className="font-mono text-[10px] text-forest">{i.fileCount}f</span>}
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {card.status === 'PROOF' && (
                            <Button size="sm" variant="secondary" className="h-7" disabled={!card.productionReady} loading={move.isPending && move.variables?.id === card.orderId} onClick={() => move.mutate({ id: card.orderId, to: 'PRODUCTION' })}>
                              <Factory /> To production
                            </Button>
                          )}
                          {card.status === 'PRODUCTION' && (
                            <>
                              <Button size="sm" variant="outline" className="h-7" loading={generate.isPending && generate.variables === card.orderId} onClick={() => generate.mutate(card.orderId)}>
                                Files
                              </Button>
                              <Button size="sm" variant="secondary" className="h-7" loading={move.isPending && move.variables?.id === card.orderId} onClick={() => setCompleteTarget(card)}>
                                <CheckCircle2 /> Complete
                              </Button>
                            </>
                          )}
                          <Button asChild size="sm" variant="ghost" className="ml-auto h-7">
                            <Link to={`/admin/orders/${card.orderId}`}>
                              Open <ArrowRight />
                            </Link>
                          </Button>
                        </div>
                      </article>
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      <ConfirmDialog
        open={!!completeTarget}
        onOpenChange={(o) => !o && setCompleteTarget(null)}
        title={`Mark ${completeTarget?.orderNumber ?? ''} completed?`}
        description="The customer is notified that the job is finished. Completed orders cannot be moved back into production."
        confirmLabel="Mark completed"
        loading={move.isPending}
        onConfirm={() => completeTarget && move.mutate({ id: completeTarget.orderId, to: 'COMPLETED' })}
      />
    </div>
  );
}
