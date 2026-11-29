/**
 * Customer dashboard home. Order of importance:
 *  1. "Needs your attention" - proofs awaiting approval (one click to review) and unpaid quotes.
 *  2. Active orders with a pipeline stepper, recent designs.
 *  3. Quick actions, profile completeness, recent invoices, notifications.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bell, CheckCircle2, CreditCard, Download, FileCheck2, ImageOff, Package, Palette, Plus, Receipt, Repeat, UserRound } from 'lucide-react';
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
import { OrderSummaryCard, needsPayment, useAwaitingProofOrders } from '@/components/orders/OrderSummaryCard';
import { proofMeta } from '@/components/proofs/proofUtils';

type ListedProof = Proof & { latestPreviewUrl?: string };

export default function OverviewPage() {
  const user = useAuth((s) => s.user);
  const active = useQuery({ queryKey: [...qk.orders, 'mine', 'overview-active'], queryFn: () => fetchOrders({ statuses: ACTIVE_STATUSES, limit: 4 }) });
  const proofs = useQuery({ queryKey: [...qk.proofs, 'awaiting'], queryFn: () => fetchPage<ListedProof>('/proofs', { status: 'awaiting_customer', limit: 5 }) });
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
  const unpaidQuotes = (active.data?.data ?? []).filter(needsPayment);
  const awaitingOrders = useAwaitingProofOrders();
  const attentionLoading = proofs.isLoading || active.isLoading;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Dashboard · ${formatDate(new Date())}`}
        title={`Welcome back, ${firstName}`}
        description={awaitingCount ? 'A few things need you before we can print. Everything else is moving along.' : 'Your proofs, production progress, invoices and saved designs - all in one place.'}
        actions={
          <Button asChild variant={awaitingCount ? 'outline' : 'default'}>
            <Link to="/products">
              <Plus /> New order
            </Link>
          </Button>
        }
      />

      {/* 1 · Needs your attention */}
      <section aria-labelledby="attention-heading">
        {attentionLoading ? (
          <Skeleton className="h-[188px] rounded-xl" />
        ) : proofs.isError ? (
          <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{errorMessage(proofs.error, 'Could not load proofs')}</p>
        ) : awaitingCount > 0 || unpaidQuotes.length > 0 ? (
          <FadeIn>
            <div className="overflow-hidden rounded-xl border border-ink bg-ink text-paper shadow-lift grid-paper-dark">
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-copper text-paper">
                  <FileCheck2 className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-copper-500">Needs your attention</div>
                  <h2 id="attention-heading" className="mt-1 font-display text-xl font-bold sm:text-2xl">
                    {awaitingCount > 0
                      ? `${awaitingCount} proof${awaitingCount === 1 ? ' is' : 's are'} waiting for your approval`
                      : `${unpaidQuotes.length} quote${unpaidQuotes.length === 1 ? ' is' : 's are'} ready to pay`}
                  </h2>
                  <p className="mt-1 text-sm text-ink-300">
                    {awaitingCount > 0 ? 'Nothing is printed until you approve. Each approval unlocks production for that item.' : 'Production starts as soon as payment is confirmed.'}
                  </p>
                </div>
                {awaitingCount > 0 && proofs.data?.data[0] && (
                  <Button asChild size="lg" className="shrink-0">
                    <Link to={`/dashboard/proofs/${proofs.data.data[0]._id}`}>
                      Review {awaitingCount > 1 ? 'first proof' : 'proof'} <ArrowRight />
                    </Link>
                  </Button>
                )}
              </div>
              <ul className="divide-y divide-ink-700 border-t border-ink-700">
                {proofs.data?.data.slice(0, 4).map((p) => {
                  const m = proofMeta(p);
                  return (
                    <li key={p._id}>
                      <Link to={`/dashboard/proofs/${p._id}`} className="group flex items-center gap-3 px-5 py-3 transition-colors hover:bg-ink-800 focus-visible:bg-ink-800 focus-visible:outline-none sm:px-6">
                        <span className="flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-ink-700 bg-paper-200">
                          {p.latestPreviewUrl ? <img src={p.latestPreviewUrl} alt="" className="h-full w-full object-contain" loading="lazy" /> : <ImageOff className="h-4 w-4 text-ink-400" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{m.productName}</span>
                          <span className="block truncate font-mono text-[11px] text-ink-300">
                            {m.orderNumber ?? 'Order'}
                            {m.lineNumber ? ` / L${m.lineNumber}` : ''} · v{p.currentVersion} · {relativeTime(p.updatedAt)}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-copper-500 group-hover:text-paper">
                          Review <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
                        </span>
                      </Link>
                    </li>
                  );
                })}
                {unpaidQuotes.map((o) => (
                  <li key={o._id}>
                    <Link to={`/dashboard/orders/${o._id}`} className="group flex items-center gap-3 px-5 py-3 transition-colors hover:bg-ink-800 focus-visible:bg-ink-800 focus-visible:outline-none sm:px-6">
                      <span className="flex h-11 w-14 shrink-0 items-center justify-center rounded-md border border-ink-700 bg-ink-800">
                        <CreditCard className="h-4 w-4 text-copper-500" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">Quote {o.orderNumber} · {formatMoney(o.totals?.total, o.currency)}</span>
                        <span className="block truncate font-mono text-[11px] text-ink-300">Awaiting payment · saved {formatDate(o.createdAt)}</span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-copper-500 group-hover:text-paper">
                        Pay <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {awaitingCount > 4 && (
                <Link to="/dashboard/proofs" className="block border-t border-ink-700 px-5 py-2.5 text-center text-xs font-semibold text-ink-300 hover:text-paper sm:px-6">
                  See all {awaitingCount} proofs
                </Link>
              )}
            </div>
          </FadeIn>
        ) : (
          <FadeIn>
            <div className="flex items-center gap-4 rounded-xl border border-forest/25 bg-forest-100/60 p-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-forest text-paper">
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h2 id="attention-heading" className="font-display text-base font-semibold text-forest">You are all caught up</h2>
                <p className="text-sm text-ink-600">No proofs or payments are waiting on you. We will notify you the moment something needs a look.</p>
              </div>
            </div>
          </FadeIn>
        )}
      </section>

      <FadeIn delay={0.04} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active orders" value={active.data?.meta.total ?? 0} loading={active.isLoading} icon={<Package />} to="/dashboard/orders" />
        <StatCard label="Proofs to approve" value={awaitingCount} loading={proofs.isLoading} icon={<FileCheck2 />} tone={awaitingCount ? 'copper' : 'default'} to="/dashboard/proofs" hint={awaitingCount ? 'Waiting on you' : undefined} />
        <StatCard label="Invoices" value={invoices.data?.meta.total ?? 0} loading={invoices.isLoading} icon={<Receipt />} to="/dashboard/invoices" />
        <StatCard label="Saved designs" value={designs.data?.meta.total ?? 0} loading={designs.isLoading} icon={<Palette />} to="/dashboard/designs" />
      </FadeIn>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <Panel title="Active orders" eyebrow="In progress" action={<PanelLink to="/dashboard/orders">View all orders</PanelLink>}>
            {active.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-[116px] rounded-xl" />
                <Skeleton className="h-[116px] rounded-xl" />
              </div>
            ) : active.isError ? (
              <p className="text-sm text-red-700">{errorMessage(active.error)}</p>
            ) : !active.data?.data.length ? (
              <InlineEmpty icon={<Package />} title="No orders in progress" body="Start a new job - you will be able to track it here from quote to dispatch.">
                <Button asChild variant="outline" size="sm">
                  <Link to="/products">Browse products</Link>
                </Button>
              </InlineEmpty>
            ) : (
              <div className="space-y-3">
                {active.data.data.map((o) => (
                  <OrderSummaryCard key={o._id} order={o} to={`/dashboard/orders/${o._id}`} awaitingProof={awaitingOrders.has(o._id)} />
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Recent designs" action={<PanelLink to="/dashboard/designs">All designs</PanelLink>}>
            {designs.isLoading ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="aspect-[4/3.6] rounded-lg" />
                ))}
              </div>
            ) : !designs.data?.data.length ? (
              <InlineEmpty icon={<Palette />} title="No saved designs yet" body="Designs you save in the online designer appear here, ready to reorder or tweak.">
                <Button asChild variant="outline" size="sm">
                  <Link to="/products">Design something</Link>
                </Button>
              </InlineEmpty>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {designs.data.data.map((d) => (
                  <Link key={d._id} to="/dashboard/designs" className="group overflow-hidden rounded-lg border bg-card transition-shadow hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <div className="flex aspect-[4/3] items-center justify-center bg-paper-200 grid-paper">
                      {d.thumbnailUrl ? <img src={d.thumbnailUrl} alt="" className="max-h-full max-w-full object-contain p-1.5" loading="lazy" /> : <Palette className="h-5 w-5 text-ink-300" />}
                    </div>
                    <div className="px-2 py-1.5">
                      <div className="truncate text-xs font-medium group-hover:text-copper-700">{d.name}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">{relativeTime(d.updatedAt)}</div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <aside className="min-w-0 space-y-6" aria-label="Shortcuts and account">
          <Panel title="Quick actions" bodyClassName="p-2 sm:p-2">
            <ul className="grid grid-cols-2 gap-1 lg:grid-cols-1">
              <QuickAction to="/products" icon={<Plus />} label="Start a new order" hint="Pick a product and size" />
              <QuickAction to="/dashboard/orders?scope=past" icon={<Repeat />} label="Reorder a past job" hint="Same artwork, fresh print" />
              <QuickAction to="/dashboard/designs" icon={<Palette />} label="Saved designs" hint="Edit or order again" />
              <QuickAction to="/dashboard/invoices" icon={<Receipt />} label="Invoices" hint="Download tax invoices" />
            </ul>
          </Panel>

          {completeness < 100 && (
            <Panel title="Finish your profile" eyebrow={user?.email}>
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ink text-paper">
                  <UserRound className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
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
                      <CheckCircle2 className={cn('h-3.5 w-3.5', !c.ok && 'opacity-30')} aria-hidden /> {c.label}
                      <span className="sr-only">{c.ok ? 'complete' : 'missing'}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-muted-foreground">A complete profile pre-fills checkout and your invoices.</p>
                <Button asChild variant="outline" size="sm" className="mt-3 w-full">
                  <Link to="/dashboard/profile">Complete profile</Link>
                </Button>
              </div>
            </Panel>
          )}

          <Panel title="Recent invoices" action={<PanelLink to="/dashboard/invoices">All</PanelLink>}>
            {invoices.isLoading ? (
              <div className="space-y-3">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-9" />
                ))}
              </div>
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
                    <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Download invoice ${inv.invoiceNumber}`} onClick={() => openSignedUrl(() => get<{ url: string }>(`/invoices/${inv._id}/download`), 'invoice')}>
                      <Download />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Latest updates" action={<PanelLink to="/dashboard/notifications">All</PanelLink>}>
            {notes.isLoading ? (
              <div className="space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-8" />
                ))}
              </div>
            ) : !notes.data?.data.length ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Bell className="h-4 w-4" /> Nothing new.
              </p>
            ) : (
              <ul className="space-y-3">
                {notes.data.data.map((n) => (
                  <li key={n._id} className="flex gap-2.5">
                    <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-ink-300/40' : 'bg-copper')} aria-hidden />
                    <div className="min-w-0 flex-1">
                      {n.link ? (
                        <Link to={n.link} className={cn('block truncate text-sm hover:text-copper-700', !n.readAt && 'font-semibold')}>
                          {n.title}
                        </Link>
                      ) : (
                        <span className={cn('block truncate text-sm', !n.readAt && 'font-semibold')}>{n.title}</span>
                      )}
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {!n.readAt && <span className="sr-only">Unread · </span>}
                        {relativeTime(n.createdAt)}
                      </span>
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

function PanelLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 rounded text-xs font-semibold text-copper-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children} <ArrowRight className="h-3 w-3" aria-hidden />
    </Link>
  );
}

function QuickAction({ to, icon, label, hint }: { to: string; icon: ReactNode; label: string; hint: string }) {
  return (
    <li>
      <Link to={to} className="group flex h-full items-center gap-3 rounded-lg p-2.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-paper-200 text-ink-600 transition-colors group-hover:bg-copper-100 group-hover:text-copper-700 [&_svg]:h-4 [&_svg]:w-4">{icon}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{label}</span>
          <span className="hidden truncate text-xs text-muted-foreground sm:block">{hint}</span>
        </span>
      </Link>
    </li>
  );
}

function InlineEmpty({ icon, title, body, children }: { icon: ReactNode; title: string; body: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-lg border border-dashed bg-paper-50 px-4 py-8 text-center">
      <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-muted text-ink-400 [&_svg]:h-5 [&_svg]:w-5">{icon}</span>
      <p className="font-display text-sm font-semibold">{title}</p>
      <p className="mt-1 max-w-xs text-xs text-muted-foreground">{body}</p>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
