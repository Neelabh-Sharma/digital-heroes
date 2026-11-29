/** Filterable proofs list used by /dashboard/proofs (cards) and /admin/proofs (table). */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, FileCheck2, ImageOff } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/common/PageHeader';
import { OrderStatusBadge, ProofBadge } from '@/components/common/StatusBadge';
import { Card, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage } from '@/services/api';
import { cn, formatDate } from '@/lib/utils';
import type { Proof, ProofStatus } from '@/types/api';
import { fetchPage, qk } from '@/components/dashboard/lib';
import { ChipFilter, Pagination, TableSkeleton } from '@/components/dashboard/ui';
import { proofMeta } from './proofUtils';

type Filter = ProofStatus | 'all';
type ListedProof = Proof & { latestPreviewUrl?: string };

export function ProofList({ basePath, variant, initialFilter = 'awaiting_customer' }: { basePath: '/dashboard' | '/admin'; variant: 'cards' | 'table'; initialFilter?: Filter }) {
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: [...qk.proofs, basePath, filter, page],
    queryFn: () => fetchPage<ListedProof>('/proofs', { status: filter === 'all' ? undefined : filter, page, limit: variant === 'table' ? 25 : 12 }),
    placeholderData: keepPreviousData,
  });

  const options: { value: Filter; label: string }[] = [
    { value: 'awaiting_customer', label: 'Awaiting approval' },
    { value: 'changes_requested', label: 'Changes requested' },
    { value: 'approved', label: 'Approved' },
    ...(variant === 'table' ? [{ value: 'draft' as Filter, label: 'Draft' }] : []),
    { value: 'all', label: 'All' },
  ];

  return (
    <div className="space-y-4">
      <ChipFilter
        value={filter}
        onChange={(v) => {
          setFilter(v);
          setPage(1);
        }}
        options={options}
      />
      {q.isLoading ? (
        variant === 'table' ? (
          <Card>
            <TableSkeleton />
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="overflow-hidden rounded-xl border bg-card">
                <Skeleton className="aspect-[16/10] rounded-none" />
                <div className="space-y-2 p-4">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-3 w-28" />
                </div>
              </div>
            ))}
          </div>
        )
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState
          icon={<FileCheck2 className="h-5 w-5" />}
          title={filter === 'awaiting_customer' ? 'No proofs waiting for approval' : 'No proofs here'}
          description={
            basePath === '/dashboard'
              ? filter === 'awaiting_customer'
                ? 'You are all caught up. When our studio prepares a new proof it appears here for your approval.'
                : 'When our studio prepares a proof for one of your orders it appears here.'
              : 'Proofs are issued automatically after payment, or manually from an order.'
          }
          action={
            basePath === '/dashboard' ? (
              filter !== 'all' ? (
                <Button variant="outline" onClick={() => { setFilter('all'); setPage(1); }}>
                  Show all proofs
                </Button>
              ) : (
                <Button asChild variant="outline">
                  <Link to="/dashboard/orders">View your orders</Link>
                </Button>
              )
            ) : undefined
          }
        />
      ) : variant === 'table' ? (
        <Card className={q.isFetching ? 'opacity-70' : ''}>
          <Table>
            <THead>
              <TR>
                <TH>Order</TH>
                <TH>Item</TH>
                <TH>Status</TH>
                <TH>Version</TH>
                <TH>Order stage</TH>
                <TH>Updated</TH>
                <TH className="text-right">Open</TH>
              </TR>
            </THead>
            <TBody>
              {q.data.data.map((p) => {
                const m = proofMeta(p);
                return (
                  <TR key={p._id}>
                    <TD className="whitespace-nowrap font-mono text-xs font-semibold">
                      {m.orderId ? (
                        <Link to={`${basePath}/orders/${m.orderId}`} className="hover:text-copper-700">
                          {m.orderNumber ?? 'Order'}
                        </Link>
                      ) : (
                        m.orderNumber ?? '-'
                      )}
                    </TD>
                    <TD className="min-w-[180px]">
                      <div className="text-sm font-medium">{m.productName}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">
                        {m.lineNumber ? `L${m.lineNumber} · ` : ''}
                        {m.size ?? ''}
                        {m.quantity ? ` · ${m.quantity} pcs` : ''}
                      </div>
                    </TD>
                    <TD>
                      <ProofBadge state={p.status} />
                    </TD>
                    <TD className="font-mono text-xs">v{p.currentVersion}</TD>
                    <TD>{m.orderStatus ? <OrderStatusBadge status={m.orderStatus} /> : '-'}</TD>
                    <TD className="whitespace-nowrap font-mono text-xs">{formatDate(p.updatedAt, true)}</TD>
                    <TD className="text-right">
                      <Link to={`${basePath}/proofs/${p._id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-copper-700 hover:underline">
                        Open <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </Card>
      ) : (
        <div className={cn('grid gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3', q.isFetching && 'opacity-70')}>
          {q.data.data.map((p) => {
            const m = proofMeta(p);
            const awaiting = p.status === 'awaiting_customer';
            return (
              <Link
                key={p._id}
                to={`${basePath}/proofs/${p._id}`}
                className={cn(
                  'group flex flex-col overflow-hidden rounded-xl border bg-card shadow-card transition-shadow hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  awaiting && 'border-copper/50',
                )}
              >
                <div className="relative flex aspect-[16/10] items-center justify-center overflow-hidden border-b bg-paper-200 grid-paper">
                  {p.latestPreviewUrl ? (
                    <img src={p.latestPreviewUrl} alt="" loading="lazy" className="max-h-full max-w-full object-contain p-3 transition-transform duration-200 group-hover:scale-[1.02] motion-reduce:transition-none" />
                  ) : (
                    <ImageOff className="h-6 w-6 text-ink-300" />
                  )}
                  <span className="absolute right-2 top-2 rounded bg-ink px-1.5 py-0.5 font-mono text-[10px] font-semibold text-paper">v{p.currentVersion}</span>
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {m.orderNumber ?? 'Order'}
                    {m.lineNumber ? ` / L${m.lineNumber}` : ''}
                  </span>
                  <h3 className="mt-1 font-display text-base font-semibold group-hover:text-copper-700">{m.productName}</h3>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {m.size}
                    {m.quantity ? ` · ${m.quantity} pcs` : ''}
                  </p>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                    <ProofBadge state={p.status} />
                    <span className="font-mono text-[10px] text-muted-foreground">{formatDate(p.updatedAt)}</span>
                  </div>
                  {awaiting && (
                    <span className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-copper px-3 py-2.5 text-sm font-semibold text-paper transition-colors group-hover:bg-copper-700">
                      Review & approve <ArrowRight className="h-4 w-4" />
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
      <Pagination meta={q.data?.meta} onPage={setPage} />
    </div>
  );
}
