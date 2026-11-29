/** Filterable proofs list used by /dashboard/proofs (cards) and /admin/proofs (table). */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, FileCheck2 } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/common/PageHeader';
import { OrderStatusBadge, ProofBadge } from '@/components/common/StatusBadge';
import { Card } from '@/components/ui/card';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage } from '@/services/api';
import { formatDate } from '@/lib/utils';
import type { Proof, ProofStatus } from '@/types/api';
import { fetchPage, qk } from '@/components/dashboard/lib';
import { CardGridSkeleton, ChipFilter, Pagination, TableSkeleton } from '@/components/dashboard/ui';
import { proofMeta } from './proofUtils';

type Filter = ProofStatus | 'all';

export function ProofList({ basePath, variant, initialFilter = 'awaiting_customer' }: { basePath: '/dashboard' | '/admin'; variant: 'cards' | 'table'; initialFilter?: Filter }) {
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: [...qk.proofs, basePath, filter, page],
    queryFn: () => fetchPage<Proof>('/proofs', { status: filter === 'all' ? undefined : filter, page, limit: variant === 'table' ? 25 : 12 }),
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
          <CardGridSkeleton count={6} />
        )
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState
          icon={<FileCheck2 className="h-5 w-5" />}
          title={filter === 'awaiting_customer' ? 'No proofs waiting for approval' : 'No proofs here'}
          description={basePath === '/dashboard' ? 'When our studio prepares a proof for one of your orders it appears here for approval.' : 'Proofs are issued automatically after payment, or manually from an order.'}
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
        <div className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-3 ${q.isFetching ? 'opacity-70' : ''}`}>
          {q.data.data.map((p) => {
            const m = proofMeta(p);
            return (
              <Link key={p._id} to={`${basePath}/proofs/${p._id}`} className="group flex flex-col rounded-xl border bg-card p-4 shadow-card transition-shadow hover:shadow-lift">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {m.orderNumber ?? 'Order'}
                    {m.lineNumber ? ` / L${m.lineNumber}` : ''}
                  </span>
                  <span className="rounded bg-ink px-1.5 py-0.5 font-mono text-[10px] font-semibold text-paper">v{p.currentVersion}</span>
                </div>
                <h3 className="mt-2 font-display text-base font-semibold group-hover:text-copper-700">{m.productName}</h3>
                <p className="font-mono text-[11px] text-muted-foreground">
                  {m.size}
                  {m.quantity ? ` · ${m.quantity} pcs` : ''}
                </p>
                <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                  <ProofBadge state={p.status} />
                  <span className="font-mono text-[10px] text-muted-foreground">{formatDate(p.updatedAt)}</span>
                </div>
                {p.status === 'awaiting_customer' && <div className="mt-3 rounded-lg bg-copper px-3 py-2 text-center text-sm font-semibold text-paper">Review & approve</div>}
              </Link>
            );
          })}
        </div>
      )}
      <Pagination meta={q.data?.meta} onPage={setPage} />
    </div>
  );
}
