/** Admin overview: pipeline counts, action queues, 30-day KPIs, recent orders (GET /admin/overview). */
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Factory, FileCheck2, IndianRupee, Package, Users } from 'lucide-react';
import { ErrorState, PageHeader } from '@/components/common/PageHeader';
import { OrderStatusBadge, PaymentBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage, get } from '@/services/api';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import { PIPELINE, type AdminOverview } from '@/types/api';
import { STATUS_LABEL, customerOf, qk } from '@/components/dashboard/lib';
import { FadeIn, Panel, StatCard, TableSkeleton } from '@/components/dashboard/ui';

export default function AdminOverviewPage() {
  const q = useQuery({ queryKey: [...qk.admin, 'overview'], queryFn: () => get<AdminOverview>('/admin/overview') });
  const o = q.data;
  const maxCount = Math.max(1, ...PIPELINE.map((s) => o?.counts?.[s] ?? 0));

  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin console"
        title="Studio overview"
        description="Live pipeline, approvals and production readiness across every job."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/reports">Reports</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/admin/production">
                Production queue <ArrowRight />
              </Link>
            </Button>
          </>
        }
      />

      <FadeIn className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Revenue · 30d" value={formatMoney(o?.revenue30d)} loading={q.isLoading} icon={<IndianRupee />} tone="ink" hint="Paid orders, incl. tax" />
        <StatCard label="Orders · 30d" value={o?.orders30d ?? 0} loading={q.isLoading} icon={<Package />} to="/admin/orders" />
        <StatCard label="Awaiting proof" value={o?.awaitingProof ?? 0} loading={q.isLoading} icon={<FileCheck2 />} tone={o?.awaitingProof ? 'copper' : 'default'} to="/admin/proofs" hint="Customer approval pending" />
        <StatCard label="Ready for production" value={o?.readyForProduction ?? 0} loading={q.isLoading} icon={<Factory />} tone={o?.readyForProduction ? 'forest' : 'default'} to="/admin/production" hint="All proofs approved" />
      </FadeIn>

      <Panel title="Pipeline" eyebrow="Orders by stage" action={<span className="font-mono text-xs text-muted-foreground">{o?.customers ?? 0} customers · {o?.counts?.archived ?? 0} archived</span>}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
          {[...PIPELINE, 'CANCELLED' as const].map((s) => {
            const n = o?.counts?.[s] ?? 0;
            return (
              <Link key={s} to={`/admin/orders?status=${s}`} className="group rounded-lg border bg-paper-50 p-3 transition-colors hover:border-ink-300">
                <div className="eyebrow">{STATUS_LABEL[s]}</div>
                <div className="mt-1 font-display text-2xl font-bold tabular-nums">{q.isLoading ? '–' : n}</div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className={cn('h-full rounded-full', s === 'COMPLETED' ? 'bg-forest' : s === 'CANCELLED' ? 'bg-red-400' : s === 'PROOF' ? 'bg-copper' : 'bg-ink')} style={{ width: `${Math.round((n / maxCount) * 100)}%` }} />
                </div>
              </Link>
            );
          })}
        </div>
      </Panel>

      <Card className="min-w-0">
        <div className="flex items-center justify-between border-b px-4 py-3 sm:px-5">
          <h2 className="font-display text-base font-semibold">Recent orders</h2>
          <Link to="/admin/orders" className="text-xs font-semibold text-copper-700 hover:underline">
            Job database →
          </Link>
        </div>
        {q.isLoading ? (
          <TableSkeleton rows={5} />
        ) : !o?.recentOrders?.length ? (
          <p className="p-6 text-center text-sm text-muted-foreground">No orders yet.</p>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Order</TH>
                <TH>Customer</TH>
                <TH>Status</TH>
                <TH>Payment</TH>
                <TH className="text-right">Total</TH>
                <TH>Placed</TH>
              </TR>
            </THead>
            <TBody>
              {o.recentOrders.map((r) => {
                const c = customerOf(r);
                return (
                  <TR key={r._id}>
                    <TD className="whitespace-nowrap font-mono text-xs font-semibold">
                      <Link to={`/admin/orders/${r._id}`} className="hover:text-copper-700">
                        {r.orderNumber}
                      </Link>
                    </TD>
                    <TD className="min-w-[160px]">
                      <div className="text-sm">{c.name}</div>
                      <div className="text-xs text-muted-foreground">{c.email}</div>
                    </TD>
                    <TD>
                      <OrderStatusBadge status={r.status} />
                    </TD>
                    <TD>
                      <PaymentBadge status={r.paymentStatus} />
                    </TD>
                    <TD className="whitespace-nowrap text-right font-semibold tabular-nums">{formatMoney(r.totals?.total, r.currency)}</TD>
                    <TD className="whitespace-nowrap font-mono text-xs">{formatDate(r.createdAt)}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      <div className="flex justify-end">
        <Link to="/admin/customers" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-600 hover:text-ink">
          <Users className="h-4 w-4" /> Manage customers
        </Link>
      </div>
    </div>
  );
}
