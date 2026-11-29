/**
 * Production queue as a kanban: ARTWORK -> PROOF -> PRODUCTION.
 * PROOF/PRODUCTION come from GET /production/queue (with readiness flags); ARTWORK jobs come from
 * GET /orders?status=ARTWORK unless the queue already includes them.
 * Moves are optimistic (the card slides to its new column immediately) and roll back if the server refuses.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, CheckCircle2, Factory, FileCheck2, Lock, LockOpen, PenTool, RefreshCw, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState, PageHeader } from '@/components/common/PageHeader';
import { ProofBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Badge, Skeleton } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tooltip } from '@/components/ui/misc';
import { errorMessage, get, patch, post } from '@/services/api';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import type { OrderStatus } from '@/types/api';
import { STATUS_LABEL, customerOf, qk } from '@/components/dashboard/lib';
import { ConfirmDialog } from '@/components/dashboard/ui';
import { normaliseQueue, type QueueCard } from '@/components/admin/adminTypes';
import { daysSince } from '@/components/admin/adminUi';
import { fetchOrders } from '@/components/orders/orderQueries';

const COLUMNS: { status: OrderStatus; title: string; hint: string; accent: string; icon: JSX.Element }[] = [
  { status: 'ARTWORK', title: 'Artwork', hint: 'Preparing / revising artwork', accent: 'bg-copper-500', icon: <PenTool /> },
  { status: 'PROOF', title: 'Proof', hint: 'Waiting for customer approval', accent: 'bg-copper', icon: <FileCheck2 /> },
  { status: 'PRODUCTION', title: 'Production', hint: 'Printing & finishing', accent: 'bg-ink', icon: <Factory /> },
];
const QUEUE_KEY = [...qk.production, 'queue'];

export default function AdminProductionPage() {
  const qc = useQueryClient();
  const reduce = useReducedMotion();
  const [completeTarget, setCompleteTarget] = useState<QueueCard | null>(null);
  const [filter, setFilter] = useState('');
  const queue = useQuery({ queryKey: QUEUE_KEY, queryFn: () => get<unknown>('/production/queue'), refetchInterval: 30_000, select: normaliseQueue });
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
    mutationFn: ({ id, to }: { id: string; to: OrderStatus; orderNumber: string }) => patch(`/admin/orders/${id}/status`, { to }),
    // Optimistic: patch the raw queue payload so the card animates to its new column straight away.
    onMutate: async ({ id, to }) => {
      await qc.cancelQueries({ queryKey: QUEUE_KEY });
      const prev = qc.getQueryData(QUEUE_KEY);
      qc.setQueryData(QUEUE_KEY, (raw: unknown) => patchQueue(raw, id, to));
      return { prev };
    },
    onSuccess: (_r, v) => {
      toast.success(v.to === 'COMPLETED' ? `${v.orderNumber} completed - customer notified` : `${v.orderNumber} released to ${STATUS_LABEL[v.to].toLowerCase()}`);
      setCompleteTarget(null);
    },
    onError: (e, v, ctx) => {
      if (ctx?.prev !== undefined) qc.setQueryData(QUEUE_KEY, ctx.prev);
      toast.error(`${v.orderNumber} could not move to ${STATUS_LABEL[v.to]}`, { description: errorMessage(e, 'Move refused') });
    },
    onSettled: invalidate,
  });
  const generate = useMutation({
    mutationFn: (card: QueueCard) => post(`/production/orders/${card.orderId}/generate`),
    onSuccess: (_r, card) => {
      toast.success(`Generating print files for ${card.orderNumber}`, { description: 'They appear on the order once rendering finishes.' });
      invalidate();
      setTimeout(invalidate, 4000);
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not generate files')),
  });

  const cards = queue.data ?? [];
  const queueHasArtwork = cards.some((c) => c.status === 'ARTWORK');
  const all = useMemo(() => {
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
          itemCount: o.itemCount,
          items: [],
        }));
    // The artwork list may still hold an order the optimistic move already took elsewhere.
    const ids = new Set(cards.map((c) => c.orderId));
    return [...cards, ...artworkCards.filter((c) => !ids.has(c.orderId))];
  }, [cards, artwork.data, queueHasArtwork]);
  const f = filter.trim().toLowerCase();
  const visible = f ? all.filter((c) => `${c.orderNumber} ${c.customerName ?? ''} ${c.items.map((i) => i.productName).join(' ')}`.toLowerCase().includes(f)) : all;
  const readyCount = all.filter((c) => c.status === 'PROOF' && c.productionReady).length;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Operations"
        title="Production queue"
        description="Every paid job from artwork to the press. Production unlocks only when every item has an approved proof."
        actions={
          <Button variant="outline" size="sm" onClick={() => invalidate()} aria-label="Refresh queue">
            <RefreshCw className={queue.isFetching || artwork.isFetching ? 'animate-spin' : ''} /> Refresh
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <Input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by order, customer, product…" className="h-9 pl-9 pr-9" aria-label="Filter queue" />
          {filter && (
            <button type="button" onClick={() => setFilter('')} className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-ink-400 hover:bg-muted" aria-label="Clear filter">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {readyCount > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-forest-100 px-3 py-1 text-xs font-semibold text-forest">
            <LockOpen className="h-3.5 w-3.5" /> {readyCount} job{readyCount === 1 ? '' : 's'} ready for the press
          </span>
        )}
        <span className="font-mono text-[11px] text-muted-foreground sm:ml-auto">Auto-refreshes every 30s</span>
      </div>

      {queue.isError && <ErrorState message={errorMessage(queue.error, 'Could not load production queue')} onRetry={() => queue.refetch()} />}

      <LayoutGroup>
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0 md:grid md:snap-none md:grid-cols-3 md:gap-4 md:overflow-visible">
          {COLUMNS.map((col) => {
            const list = visible.filter((c) => c.status === col.status);
            const loading = col.status === 'ARTWORK' && !queueHasArtwork ? artwork.isLoading : queue.isLoading;
            return (
              <section key={col.status} aria-labelledby={`col-${col.status}`} className="flex w-[85%] min-w-0 shrink-0 snap-start flex-col overflow-hidden rounded-xl border bg-paper-50 sm:w-[60%] md:w-auto">
                <div className={cn('h-1', col.accent)} aria-hidden />
                <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-card text-ink-600 shadow-sm [&_svg]:h-3.5 [&_svg]:w-3.5">{col.icon}</span>
                    <div className="min-w-0">
                      <h2 id={`col-${col.status}`} className="font-display text-sm font-semibold">
                        {col.title}
                      </h2>
                      <p className="truncate text-[11px] text-muted-foreground">{col.hint}</p>
                    </div>
                  </div>
                  <span className="min-w-[24px] rounded-full bg-ink px-2 py-0.5 text-center font-mono text-[11px] tabular-nums text-paper" aria-label={`${list.length} jobs`}>
                    {loading ? '·' : list.length}
                  </span>
                </header>
                <div className="flex-1 space-y-3 p-3 md:min-h-[240px]">
                  {loading ? (
                    [0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-lg" />)
                  ) : (
                    <>
                      <AnimatePresence initial={false}>
                        {list.map((card) => (
                          <KanbanCard
                            key={card.orderId}
                            card={card}
                            reduce={!!reduce}
                            moving={move.isPending && move.variables?.id === card.orderId}
                            generating={generate.isPending && generate.variables?.orderId === card.orderId}
                            onToProduction={() => move.mutate({ id: card.orderId, to: 'PRODUCTION', orderNumber: card.orderNumber })}
                            onGenerate={() => generate.mutate(card)}
                            onComplete={() => setCompleteTarget(card)}
                          />
                        ))}
                      </AnimatePresence>
                      {!list.length && (
                        <motion.p layout={!reduce} className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                          {f ? 'No matching jobs.' : col.status === 'PRODUCTION' ? 'Nothing on the press. Jobs land here once proofs are approved.' : col.status === 'PROOF' ? 'No proofs waiting on customers.' : 'No artwork to prepare.'}
                        </motion.p>
                      )}
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </LayoutGroup>

      <ConfirmDialog
        open={!!completeTarget}
        onOpenChange={(o) => !o && !move.isPending && setCompleteTarget(null)}
        title={`Mark ${completeTarget?.orderNumber ?? ''} completed?`}
        description="The customer is notified that the job is finished. Completed orders cannot be moved back into production."
        confirmLabel="Mark completed"
        loading={move.isPending}
        onConfirm={() => completeTarget && move.mutate({ id: completeTarget.orderId, to: 'COMPLETED', orderNumber: completeTarget.orderNumber })}
      />
    </div>
  );
}

function KanbanCard({
  card,
  reduce,
  moving,
  generating,
  onToProduction,
  onGenerate,
  onComplete,
}: {
  card: QueueCard;
  reduce: boolean;
  moving: boolean;
  generating: boolean;
  onToProduction: () => void;
  onGenerate: () => void;
  onComplete: () => void;
}) {
  const total = card.itemCount ?? card.items.length;
  const approved = card.approvedCount ?? card.items.filter((i) => i.proofState === 'approved').length;
  const pending = Math.max(0, total - approved);
  const ready = card.productionReady;
  const age = daysSince(card.createdAt);
  const isProof = card.status === 'PROOF';
  const isProd = card.status === 'PRODUCTION';

  return (
    <motion.article
      layout={!reduce}
      layoutId={reduce ? undefined : `kanban-${card.orderId}`}
      initial={reduce ? false : { opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
      transition={{ type: 'spring', stiffness: 500, damping: 40, mass: 0.8 }}
      className={cn('rounded-lg border bg-card p-3 shadow-sm', isProof && ready && 'border-forest/50 ring-1 ring-forest/30', moving && 'opacity-80')}
      aria-busy={moving || undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={`/admin/orders/${card.orderId}`} className="rounded font-mono text-xs font-semibold hover:text-copper-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {card.orderNumber}
          </Link>
          <p className="truncate text-sm">{card.customerName ?? '-'}</p>
        </div>
        {card.status === 'ARTWORK' ? (
          <Badge variant="warning">
            <PenTool className="h-3 w-3" /> In studio
          </Badge>
        ) : isProd ? (
          card.filesReady ? (
            <Badge variant="forest">
              <CheckCircle2 className="h-3 w-3" /> Files ready
            </Badge>
          ) : (
            <Badge variant="muted">
              <Factory className="h-3 w-3" /> No files yet
            </Badge>
          )
        ) : ready ? (
          <Badge variant="forest">
            <LockOpen className="h-3 w-3" /> Ready
          </Badge>
        ) : (
          <Tooltip content={`Locked - ${pending} proof${pending === 1 ? '' : 's'} awaiting approval`}>
            <span>
              <Badge variant="muted">
                <Lock className="h-3 w-3" /> Locked
              </Badge>
            </span>
          </Tooltip>
        )}
      </div>
      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
        {formatDate(card.createdAt)}
        {age != null && age > 0 ? ` · ${age}d in pipeline` : ''}
        {card.total != null ? ` · ${formatMoney(card.total, card.currency)}` : ''}
      </p>

      {total > 0 && card.status !== 'ARTWORK' && (
        <div className="mt-2 flex items-center gap-2" title={`${approved} of ${total} proofs approved`}>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className={cn('h-full rounded-full transition-[width] duration-500', approved === total ? 'bg-forest' : 'bg-copper')} style={{ width: `${(approved / total) * 100}%` }} />
          </div>
          <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
            {approved}/{total} approved
          </span>
        </div>
      )}

      {card.items.length > 0 && (
        <ul className="mt-2 space-y-1 border-t pt-2">
          {card.items.map((i) => (
            <li key={i.id} className="flex items-center gap-2 text-xs">
              <span className="font-mono text-[10px] text-muted-foreground">L{i.lineNumber ?? '?'}</span>
              <span className="min-w-0 flex-1 truncate">{i.productName}</span>
              {i.proofState && <ProofBadge state={i.proofState} />}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {isProof &&
          (ready ? (
            <Button size="sm" variant="secondary" loading={moving} onClick={onToProduction}>
              <Factory /> To production
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <Lock className="h-3 w-3" /> Waiting on {pending || 'customer'} approval{pending === 1 ? '' : 's'}
            </span>
          ))}
        {isProd && (
          <>
            <Button size="sm" variant="outline" loading={generating} disabled={moving} onClick={onGenerate}>
              {card.filesReady ? 'Regenerate files' : 'Generate files'}
            </Button>
            <Button size="sm" variant="secondary" loading={moving} disabled={generating} onClick={onComplete}>
              <CheckCircle2 /> Complete
            </Button>
          </>
        )}
        <Button asChild size="sm" variant="ghost" className="ml-auto">
          <Link to={`/admin/orders/${card.orderId}`} aria-label={`Open ${card.orderNumber}`}>
            Open <ArrowRight />
          </Link>
        </Button>
      </div>
    </motion.article>
  );
}

/** Apply a status move to whatever shape the queue endpoint returned (COMPLETED leaves the board). */
function patchQueue(raw: unknown, id: string, to: OrderStatus): unknown {
  const apply = (list: unknown[]) =>
    (list as Record<string, unknown>[])
      .filter((o) => !(to === 'COMPLETED' && String(o.orderId ?? o._id) === id))
      .map((o) => (String(o.orderId ?? o._id) === id ? { ...o, status: to } : o));
  if (Array.isArray(raw)) return apply(raw);
  if (raw && typeof raw === 'object' && Array.isArray((raw as { orders?: unknown[] }).orders)) return { ...(raw as object), orders: apply((raw as { orders: unknown[] }).orders) };
  return raw;
}
