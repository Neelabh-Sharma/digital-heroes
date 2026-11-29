/** Customer dashboard home: account status, active jobs, proofs awaiting approval, invoices, designs, notifications. */
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bell, CheckCircle2, Download, FileCheck2, Package, Palette, Receipt, UserRound } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { Progress } from '@/components/ui/misc';
import { errorMessage, get } from '@/services/api';
import { useAuth } from '@/store/auth';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import type { Design, Invoice, Notification, Proof } from '@/types/api';
import { ACTIVE_STATUSES, fetchPage, openSignedUrl, qk, relativeTime } from '@/components/dashboard/lib';
import { FadeIn, Panel, StatCard } from '@/components/dashboard/ui';
import { fetchOrders } from '@/components/orders/orderQueries';
import { OrderSummaryCard } from '@/components/orders/OrderSummaryCard';
import { proofTitle } from '@/components/proofs/proofUtils';

export default function OverviewPage() {
  const user = useAuth((s) => s.user);
  const active = useQuery({ queryKey: [...qk.orders, 'mine', 'overview-active'], queryFn: () => fetchOrders({ statuses: ACTIVE_STATUSES, limit: 4 }) });
  const proofs = useQuery({ queryKey: [...qk.proofs, 'awaiting'], queryFn: () => fetchPage<Proof>('/proofs', { status: 'awaiting_customer', limit: 5 }) });
  const invoices = useQuery({ queryKey: [...qk.invoices, 'recent'], queryFn: () => fetchPage<Invoice>('/invoices', { limit: 3 }) });
  const designs = useQuery({ queryKey: [...qk.designs, 'recent'], queryFn: () => fetchPage<Design>('/designs', { limit: 4 }) });
  const notes = useQuery({ queryKey: [...qk.notifications, 'overview'], queryFn: () => fetchPage<Notification>('/notifications', { limit: 5 }) });

  const profileChecks = [
    { label: 'Name', ok: !!user?.name },
    { label: 'Phone', ok: !!user?.phone },
    { label: 'Company', ok: !!user?.company },
    { label: 'Delivery address', ok: !!(user?.address?.line1 && user?.address?.city && user?.address?.postalCode) },
  ];
  const completeness = Math.round((profileChecks.filter((c) => c.ok).length / profileChecks.length) * 100);
  const firstName = user?.name?.split(' ')[0] ?? 'there';
  const awaitingCount = proofs.data?.meta.total ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Dashboard · ${formatDate(new Date())}`}
        title={`Welcome back, ${firstName}`}
        description="Everything about your print jobs in one place - proofs, production progress, invoices and saved designs."
        actions={
          <Button asChild>
            <Link to="/products">
              New order <ArrowRight />
            </Link>
          </Button>
        }
      />

      <FadeIn className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active orders" value={active.data?.meta.total ?? 0} loading={active.isLoading} icon={<Package />} to="/dashboard/orders" />
        <StatCard label="Proofs to approve" value={awaitingCount} loading={proofs.isLoading} icon={<FileCheck2 />} tone={awaitingCount ? 'copper' : 'default'} to="/dashboard/proofs" />
        <StatCard label="Invoices" value={invoices.data?.meta.total ?? 0} loading={invoices.isLoading} icon={<Receipt />} to="/dashboard/invoices" />
        <StatCard label="Saved designs" value={designs.data?.meta.total ?? 0} loading={designs.isLoading} icon={<Palette />} to="/dashboard/designs" />
      </FadeIn>

      {awaitingCount > 0 && (
        <FadeIn delay={0.05}>
          <div className="overflow-hidden rounded-xl border border-copper/40 bg-ink text-paper grid-paper-dark">
            <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-copper-500">Action needed</div>
                <h2 className="mt-1 font-display text-xl font-bold">
                  {awaitingCount} proof{awaitingCount === 1 ? ' is' : 's are'} waiting for your approval
                </h2>
                <p className="mt-1 text-sm text-ink-300">Nothing is printed until you approve. Check each proof carefully.</p>
              </div>
              <Button asChild className="shrink-0">
                <Link to={proofs.data?.data[0] ? `/dashboard/proofs/${proofs.data.data[0]._id}` : '/dashboard/proofs'}>Review now</Link>
              </Button>
            </div>
            <ul className="divide-y divide-ink-700 border-t border-ink-700">
              {proofs.data?.data.slice(0, 3).map((p) => (
                <li key={p._id}>
                  <Link to={`/dashboard/proofs/${p._id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-ink-800">
                    <span className="rounded bg-copper px-1.5 py-0.5 font-mono text-[10px] font-semibold">v{p.currentVersion}</span>
                    <span className="min-w-0 flex-1 truncate">{proofTitle(p)}</span>
                    <ArrowRight className="h-4 w-4 text-ink-300" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </FadeIn>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <Panel
            title="Active orders"
            action={
              <Link to="/dashboard/orders" className="text-xs font-semibold text-copper-700 hover:underline">
                View all
              </Link>
            }
          >
            {active.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-24" />
                <Skeleton className="h-24" />
              </div>
            ) : active.isError ? (
              <p className="text-sm text-red-700">{errorMessage(active.error)}</p>
            ) : !active.data?.data.length ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                No orders in progress.{' '}
                <Link to="/products" className="font-semibold text-copper-700 hover:underline">
                  Browse the catalogue
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {active.data.data.map((o) => (
                  <OrderSummaryCard key={o._id} order={o} to={`/dashboard/orders/${o._id}`} />
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title="Saved designs"
            action={
              <Link to="/dashboard/designs" className="text-xs font-semibold text-copper-700 hover:underline">
                All designs
              </Link>
            }
          >
            {designs.isLoading ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="aspect-[4/3]" />
                ))}
              </div>
            ) : !designs.data?.data.length ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Designs you save in the online designer appear here.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {designs.data.data.map((d) => (
                  <Link key={d._id} to="/dashboard/designs" className="group overflow-hidden rounded-lg border bg-card">
                    <div className="flex aspect-[4/3] items-center justify-center bg-paper-200 grid-paper">
                      {d.thumbnailUrl ? <img src={d.thumbnailUrl} alt="" className="max-h-full max-w-full object-contain p-1.5" loading="lazy" /> : <Palette className="h-5 w-5 text-ink-300" />}
                    </div>
                    <div className="truncate px-2 py-1.5 text-xs font-medium group-hover:text-copper-700">{d.name}</div>
                  </Link>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <aside className="min-w-0 space-y-6">
          <Panel title="Account" eyebrow={user?.email}>
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-ink text-paper">
                <UserRound className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="truncate font-semibold">{user?.name}</div>
                <div className="font-mono text-[11px] text-muted-foreground">Member since {formatDate(user?.createdAt)}</div>
              </div>
            </div>
            <div className="mt-4">
              <div className="mb-1.5 flex justify-between font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                <span>Profile</span>
                <span>{completeness}%</span>
              </div>
              <Progress value={completeness} />
              <ul className="mt-3 grid grid-cols-2 gap-1.5 text-xs">
                {profileChecks.map((c) => (
                  <li key={c.label} className={cn('flex items-center gap-1.5', c.ok ? 'text-forest' : 'text-muted-foreground')}>
                    <CheckCircle2 className={cn('h-3.5 w-3.5', !c.ok && 'opacity-30')} /> {c.label}
                  </li>
                ))}
              </ul>
              {completeness < 100 && (
                <Button asChild variant="outline" size="sm" className="mt-4 w-full">
                  <Link to="/dashboard/profile">Complete profile</Link>
                </Button>
              )}
            </div>
          </Panel>

          <Panel
            title="Recent invoices"
            action={
              <Link to="/dashboard/invoices" className="text-xs font-semibold text-copper-700 hover:underline">
                All
              </Link>
            }
          >
            {invoices.isLoading ? (
              <Skeleton className="h-24" />
            ) : !invoices.data?.data.length ? (
              <p className="text-sm text-muted-foreground">Invoices are issued automatically once payment is confirmed.</p>
            ) : (
              <ul className="divide-y">
                {invoices.data.data.map((inv) => (
                  <li key={inv._id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-sm font-semibold">{inv.invoiceNumber}</div>
                      <div className="text-xs text-muted-foreground">{formatDate(inv.issuedAt)}</div>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">{formatMoney(inv.total, inv.currency)}</span>
                    <Button variant="ghost" size="icon" aria-label={`Download ${inv.invoiceNumber}`} onClick={() => openSignedUrl(() => get<{ url: string }>(`/invoices/${inv._id}/download`), 'invoice')}>
                      <Download />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Notifications"
            action={
              <Link to="/dashboard/notifications" className="text-xs font-semibold text-copper-700 hover:underline">
                All
              </Link>
            }
          >
            {notes.isLoading ? (
              <Skeleton className="h-28" />
            ) : !notes.data?.data.length ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Bell className="h-4 w-4" /> Nothing new.
              </p>
            ) : (
              <ul className="space-y-3">
                {notes.data.data.map((n) => (
                  <li key={n._id} className="flex gap-2.5">
                    <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-ink-300/40' : 'bg-copper')} />
                    <div className="min-w-0 flex-1">
                      {n.link ? (
                        <Link to={n.link} className={cn('block truncate text-sm hover:text-copper-700', !n.readAt && 'font-semibold')}>
                          {n.title}
                        </Link>
                      ) : (
                        <span className={cn('block truncate text-sm', !n.readAt && 'font-semibold')}>{n.title}</span>
                      )}
                      <span className="font-mono text-[10px] text-muted-foreground">{relativeTime(n.createdAt)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      </div>
    </div>
  );
}
