/**
 * Admin overview: 30-day KPIs with deltas vs the previous 30 days, a "needs action" triage list,
 * revenue trend, pipeline counts, recent orders and recent activity (GET /admin/overview,
 * /reports/summary, /production/queue, /admin/audit-logs).
 */
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { motion, useReducedMotion } from 'framer-motion';
import { Activity, ArrowRight, CheckCircle2, ChevronRight, Factory, FileCheck2, IndianRupee, Inbox, Package, PenTool, RotateCcw, Timer } from 'lucide-react';
import { ErrorState, PageHeader } from '@/components/common/PageHeader';
import { OrderStatusBadge, PaymentBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { errorMessage, get } from '@/services/api';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import { PIPELINE, type AdminOverview, type AuditLogEntry, type ReportSummary } from '@/types/api';
import { STATUS_LABEL, customerOf, fetchPage, isoDate, qk, relativeTime } from '@/components/dashboard/lib';
import { FadeIn, Panel, StatCard } from '@/components/dashboard/ui';
import { fetchOrders } from '@/components/orders/orderQueries';
import { normaliseQueue, type QueueCard } from '@/components/admin/adminTypes';
import { AXIS_TICK, CHART_GRID, ChartEmpty, ChartTooltip, Delta, compactRupees, daysSince } from '@/components/admin/adminUi';

const COPPER = '#C8642D';
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDate(d);
};

type ActionTone = 'forest' | 'copper' | 'warning' | 'muted';
interface ActionItem {
  id: string;
  orderId: string;
  orderNumber: string;
  customer?: string;
  title: string;
  detail: string;
  tone: ActionTone;
  icon: JSX.Element;
  rank: number;
  age?: number;
}

/** Turn the production queue (+ artwork column) into a prioritised to-do list. */
function buildActions(queue: QueueCard[], artwork: QueueCard[]): ActionItem[] {
  const out: ActionItem[] = [];
  for (const c of [...queue, ...artwork]) {
    const age = daysSince(c.createdAt);
    const base = { id: `${c.orderId}-${c.status}`, orderId: c.orderId, orderNumber: c.orderNumber, customer: c.customerName, age };
    const changes = c.items.filter((i) => i.proofState === 'changes_requested').length;
    if (c.status === 'PROOF' && c.productionReady) {
      out.push({ ...base, title: 'Ready for production', detail: 'All proofs approved - move it to the press', tone: 'forest', icon: <Factory />, rank: 0 });
    } else if (c.status === 'PROOF' && changes) {
      out.push({ ...base, title: 'Changes requested', detail: `${changes} item${changes === 1 ? '' : 's'} need revised artwork`, tone: 'warning', icon: <RotateCcw />, rank: 1 });
    } else if (c.status === 'ARTWORK') {
      out.push({ ...base, title: 'Prepare artwork', detail: 'Issue a proof for every item', tone: 'copper', icon: <PenTool />, rank: 2 });
    } else if (c.status === 'PRODUCTION') {
      out.push({
        ...base,
        title: c.filesReady ? 'Finish & complete' : 'Generate print files',
        detail: c.filesReady ? 'Print files ready - mark complete when dispatched' : 'Approved artwork has no print-ready files yet',
        tone: c.filesReady ? 'muted' : 'copper',
        icon: c.filesReady ? <CheckCircle2 /> : <Factory />,
        rank: c.filesReady ? 4 : 2,
      });
    } else if (c.status === 'PROOF') {
      const pending = c.itemCount != null && c.approvedCount != null ? c.itemCount - c.approvedCount : undefined;
      out.push({ ...base, title: 'Awaiting customer', detail: pending ? `${pending} proof${pending === 1 ? '' : 's'} pending approval` : 'Proof sent - waiting for approval', tone: 'muted', icon: <Timer />, rank: (age ?? 0) >= 3 ? 3 : 5 });
    }
  }
  return out.sort((a, b) => a.rank - b.rank || (b.age ?? 0) - (a.age ?? 0));
}

const TONE: Record<ActionTone, string> = {
  forest: 'bg-forest-100 text-forest',
  copper: 'bg-copper-100 text-copper-700',
  warning: 'bg-amber-100 text-amber-800',
  muted: 'bg-muted text-ink-600',
};

export default function AdminOverviewPage() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const q = useQuery({ queryKey: [...qk.admin, 'overview'], queryFn: () => get<AdminOverview>('/admin/overview') });
  const o = q.data;

  // Same keys as the Reports page / production queue so navigating there is instant.
  const curFrom = daysAgo(29);
  const today = isoDate(new Date());
  const current = useQuery({ queryKey: ['reports', curFrom, today], queryFn: () => get<ReportSummary>('/reports/summary', { from: curFrom, to: today }), staleTime: 60_000 });
  const prevFrom = daysAgo(59);
  const prevTo = daysAgo(30);
  const previous = useQuery({ queryKey: ['reports', prevFrom, prevTo], queryFn: () => get<ReportSummary>('/reports/summary', { from: prevFrom, to: prevTo }), staleTime: 5 * 60_000 });
  const queue = useQuery({ queryKey: [...qk.production, 'queue'], queryFn: () => get<unknown>('/production/queue'), refetchInterval: 30_000, select: normaliseQueue });
  const artwork = useQuery({ queryKey: [...qk.orders, 'admin', 'artwork-column'], queryFn: () => fetchOrders({ statuses: ['ARTWORK'], limit: 50 }), refetchInterval: 30_000 });
  const activity = useQuery({
    queryKey: [...qk.admin, 'audit', 'recent'],
    queryFn: () => fetchPage<AuditLogEntry>('/admin/audit-logs', { page: 1, limit: 30 }),
    refetchInterval: 60_000,
    select: (r) => r.data.filter((a) => a.action !== 'auth.login' && a.action !== 'auth.register').slice(0, 8),
  });

  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;

  const queueCards = queue.data ?? [];
  const artworkCards: QueueCard[] = queueCards.some((c) => c.status === 'ARTWORK')
    ? []
    : (artwork.data?.data ?? []).map((a) => ({ orderId: a._id, orderNumber: a.orderNumber, status: a.status, customerName: customerOf(a).name, productionReady: a.productionReady, createdAt: a.paidAt ?? a.createdAt, items: [] }));
  const actions = buildActions(queueCards, artworkCards);
  const urgent = actions.filter((a) => a.rank < 5).length;
  const actionsLoading = queue.isLoading || artwork.isLoading;

  const maxCount = Math.max(1, ...PIPELINE.map((s) => o?.counts?.[s] ?? 0));
  const cur = current.data?.totals;
  const prev = previous.data?.totals;
  const daily = fillDays(current.data?.revenueByDay ?? [], curFrom, 30);
  const hasRevenue = daily.some((d) => d.revenue > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin console"
        title="Studio overview"
        description="What needs you today, how the last 30 days went, and where every job sits in the pipeline."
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
        <StatCard
          label="Revenue · 30d"
          value={formatMoney(o?.revenue30d)}
          loading={q.isLoading}
          icon={<IndianRupee />}
          tone="ink"
          hint={cur && prev ? <Delta current={cur.revenue} previous={prev.revenue} className="text-ink-300" /> : 'Paid orders, incl. tax'}
        />
        <StatCard
          label="Paid orders · 30d"
          value={o?.orders30d ?? 0}
          loading={q.isLoading}
          icon={<Package />}
          to="/admin/orders"
          hint={cur && prev ? <Delta current={cur.paidOrders} previous={prev.paidOrders} /> : undefined}
        />
        <StatCard label="Awaiting proof" value={o?.awaitingProof ?? 0} loading={q.isLoading} icon={<FileCheck2 />} tone={o?.awaitingProof ? 'copper' : 'default'} to="/admin/proofs" hint="Customer approval pending" />
        <StatCard
          label="Ready for production"
          value={o?.readyForProduction ?? 0}
          loading={q.isLoading}
          icon={<Factory />}
          tone={o?.readyForProduction ? 'forest' : 'default'}
          to="/admin/production"
          hint={o?.readyForProduction ? 'All proofs approved - move to press' : 'Nothing waiting'}
        />
      </FadeIn>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Panel
          title="Needs action"
          eyebrow={actionsLoading ? 'Triage' : urgent ? `${urgent} job${urgent === 1 ? '' : 's'} waiting on the studio` : 'Triage'}
          bodyClassName="p-0 sm:p-0"
          action={
            <Link to="/admin/production" className="text-xs font-semibold text-copper-700 hover:underline">
              Open queue →
            </Link>
          }
        >
          {actionsLoading ? (
            <div className="divide-y">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-lg" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-3 w-56" />
                  </div>
                </div>
              ))}
            </div>
          ) : queue.isError ? (
            <p className="px-5 py-8 text-center text-sm text-red-700">{errorMessage(queue.error, 'Could not load the production queue')}</p>
          ) : !actions.length ? (
            <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-forest-100 text-forest">
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <p className="font-medium">All clear</p>
              <p className="text-sm text-muted-foreground">No jobs are waiting on the studio right now.</p>
            </div>
          ) : (
            <ul className="divide-y">
              {actions.slice(0, 7).map((a, i) => (
                <motion.li key={a.id} initial={reduce ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: Math.min(i, 8) * 0.03 }}>
                  <Link to={`/admin/orders/${a.orderId}`} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-paper-50 focus-visible:bg-paper-50 focus-visible:outline-none sm:px-5">
                    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg [&_svg]:h-4 [&_svg]:w-4', TONE[a.tone])}>{a.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-sm font-semibold">{a.title}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">{a.orderNumber}</span>
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {a.customer ? `${a.customer} · ` : ''}
                        {a.detail}
                      </span>
                    </span>
                    {a.age != null && (
                      <span className={cn('shrink-0 font-mono text-[11px]', a.age >= 3 && a.rank < 5 ? 'font-semibold text-copper-700' : 'text-muted-foreground')}>{a.age === 0 ? 'today' : `${a.age}d`}</span>
                    )}
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-300 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </motion.li>
              ))}
            </ul>
          )}
          {actions.length > 7 && (
            <div className="border-t px-5 py-2.5 text-right">
              <Link to="/admin/production" className="text-xs font-semibold text-copper-700 hover:underline">
                +{actions.length - 7} more in the production queue
              </Link>
            </div>
          )}
        </Panel>

        <Panel
          title="Revenue · last 30 days"
          eyebrow={cur ? `${formatMoney(cur.revenue)} · ${cur.paidOrders} paid order${cur.paidOrders === 1 ? '' : 's'}` : 'Paid orders, incl. tax'}
          action={
            <Link to="/admin/reports" className="text-xs font-semibold text-copper-700 hover:underline">
              Full report →
            </Link>
          }
        >
          {current.isLoading ? (
            <Skeleton className="h-56" />
          ) : current.isError ? (
            <ChartEmpty height="h-56">
              <span>Revenue trend unavailable.</span>
              <Button variant="link" size="sm" onClick={() => current.refetch()}>
                Retry
              </Button>
            </ChartEmpty>
          ) : !hasRevenue ? (
            <ChartEmpty height="h-56">
              <span className="font-medium text-ink">No paid orders in the last 30 days</span>
              <span className="text-xs">Revenue appears here once a payment is confirmed.</span>
            </ChartEmpty>
          ) : (
            <div className="h-56" role="img" aria-label={`Daily revenue for the last 30 days, total ${formatMoney(cur?.revenue)}`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={daily} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CHART_GRID} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={28} />
                  <YAxis tickFormatter={compactRupees} tick={AXIS_TICK} tickLine={false} axisLine={false} width={52} allowDecimals={false} />
                  <Tooltip cursor={{ fill: 'rgba(20,26,38,0.05)' }} content={<ChartTooltip money={['revenue']} names={{ revenue: 'Revenue', orders: 'Orders' }} />} />
                  <Bar dataKey="revenue" fill={COPPER} radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive={!reduce} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Pipeline" eyebrow="Open orders by stage" action={<span className="font-mono text-xs text-muted-foreground">{o?.customers ?? 0} customers · {o?.counts?.archived ?? 0} archived</span>}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {[...PIPELINE, 'CANCELLED' as const].map((s) => {
            const n = o?.counts?.[s] ?? 0;
            return (
              <Link key={s} to={`/admin/orders?status=${s}`} className="group rounded-lg border bg-paper-50 p-3 transition-colors hover:border-ink-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <div className="eyebrow">{STATUS_LABEL[s]}</div>
                <div className="mt-1 font-display text-2xl font-bold tabular-nums">{q.isLoading ? <Skeleton className="h-8 w-8" /> : n}</div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn('h-full rounded-full transition-[width] duration-500', s === 'COMPLETED' ? 'bg-forest' : s === 'CANCELLED' ? 'bg-red-400' : s === 'PROOF' ? 'bg-copper' : 'bg-ink')}
                    style={{ width: `${Math.round((n / maxCount) * 100)}%` }}
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel
          title="Recent orders"
          bodyClassName="p-0 sm:p-0"
          action={
            <Link to="/admin/orders" className="text-xs font-semibold text-copper-700 hover:underline">
              All orders →
            </Link>
          }
        >
          {q.isLoading ? (
            <div className="divide-y">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-4 flex-1" />
                  <Skeleton className="h-5 w-20 rounded-full" />
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          ) : !o?.recentOrders?.length ? (
            <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
              <Inbox className="h-5 w-5 text-ink-300" />
              <p className="text-sm text-muted-foreground">No orders yet - they appear here as customers check out.</p>
            </div>
          ) : (
            <ul className="divide-y">
              {o.recentOrders.map((r) => {
                const c = customerOf(r);
                return (
                  <li key={r._id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/admin/orders/${r._id}`)}
                      className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-paper-50 focus-visible:bg-paper-50 focus-visible:outline-none sm:grid-cols-[130px_minmax(0,1fr)_auto_auto_96px] sm:px-5"
                    >
                      <span className="font-mono text-xs font-semibold">{r.orderNumber}</span>
                      <span className="order-3 col-span-2 min-w-0 truncate text-sm sm:order-none sm:col-span-1">
                        {c.name}
                        <span className="hidden text-xs text-muted-foreground md:inline"> · {c.email}</span>
                      </span>
                      <span className="order-4 flex items-center gap-1.5 sm:order-none">
                        <OrderStatusBadge status={r.status} />
                        <span className="hidden lg:inline-flex">
                          <PaymentBadge status={r.paymentStatus} />
                        </span>
                      </span>
                      <span className="text-right text-sm font-semibold tabular-nums">{formatMoney(r.totals?.total, r.currency)}</span>
                      <span className="order-5 text-right font-mono text-[11px] text-muted-foreground sm:order-none">{formatDate(r.createdAt)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Recent activity" eyebrow="Audit trail" bodyClassName="p-0 sm:p-0" action={<Link to="/admin/settings" className="text-xs font-semibold text-copper-700 hover:underline">Full log →</Link>}>
          {activity.isLoading ? (
            <div className="space-y-3 p-4 sm:p-5">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex gap-3">
                  <Skeleton className="h-2 w-2 shrink-0 translate-y-1.5 rounded-full" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-4/5" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                </div>
              ))}
            </div>
          ) : activity.isError || !activity.data?.length ? (
            <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
              <Activity className="h-5 w-5 text-ink-300" />
              <p className="text-sm text-muted-foreground">{activity.isError ? 'Activity unavailable right now.' : 'No activity recorded yet.'}</p>
            </div>
          ) : (
            <ol className="relative space-y-0 px-4 py-3 sm:px-5">
              {activity.data.map((a) => {
                const actor = a.actor && typeof a.actor === 'object' ? a.actor.name : a.actorRole === 'system' ? 'System' : a.actorRole;
                const href = a.entityType === 'Order' && a.entityId ? `/admin/orders/${a.entityId}` : undefined;
                const body = (
                  <>
                    <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', dotColor(a.action))} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-snug text-ink">{a.summary ?? a.action}</span>
                      <span className="block font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        {actor} · {relativeTime(a.createdAt)}
                      </span>
                    </span>
                  </>
                );
                return (
                  <li key={a._id} className="border-b border-dashed last:border-0">
                    {href ? (
                      <Link to={href} className="-mx-2 flex gap-3 rounded-md px-2 py-2 hover:bg-paper-50">
                        {body}
                      </Link>
                    ) : (
                      <div className="flex gap-3 py-2">{body}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </Panel>
      </div>
    </div>
  );
}

function dotColor(action: string) {
  if (action.includes('approved') || action.includes('succeeded') || action.includes('production_ready')) return 'bg-forest';
  if (action.includes('failed') || action.includes('mismatch') || action.includes('refund') || action.includes('deactivate') || action.includes('delete')) return 'bg-red-500';
  if (action.startsWith('proof') || action.startsWith('order')) return 'bg-copper';
  return 'bg-ink-300';
}

/** Fill gaps so the trend line is continuous (the API only returns days with revenue). */
function fillDays(rows: ReportSummary['revenueByDay'], from: string, days: number) {
  const byDate = new Map(rows.map((r) => [r.date.slice(0, 10), r]));
  const start = new Date(`${from}T00:00:00`);
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = isoDate(d);
    const r = byDate.get(key);
    return { date: key, label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), revenue: r?.revenue ?? 0, orders: r?.orders ?? 0 };
  });
}
