/** Notifications: all / unread, grouped by day, optimistic mark-one-read, mark all read. */
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, CheckCheck, CheckCircle2, CreditCard, FileCheck2, Info, KeyRound, Layers, MessageSquareWarning, Package, PackageCheck, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { errorMessage, get, patch, post } from '@/services/api';
import { cn, formatDate } from '@/lib/utils';
import type { Notification } from '@/types/api';
import { fetchPage, qk, relativeTime, type Paged } from '@/components/dashboard/lib';
import { ChipFilter, Pagination } from '@/components/dashboard/ui';

const TYPE_META: Record<string, { icon: ReactNode; tone: string; label: string }> = {
  order_created: { icon: <Package />, tone: 'bg-muted text-ink-600', label: 'Order' },
  payment_received: { icon: <CreditCard />, tone: 'bg-forest-100 text-forest', label: 'Payment' },
  proof_ready: { icon: <FileCheck2 />, tone: 'bg-copper-100 text-copper-700', label: 'Proof ready' },
  proof_approved: { icon: <CheckCircle2 />, tone: 'bg-forest-100 text-forest', label: 'Approved' },
  proof_changes_requested: { icon: <MessageSquareWarning />, tone: 'bg-amber-100 text-amber-800', label: 'Changes' },
  status_changed: { icon: <Package />, tone: 'bg-sky-100 text-sky-800', label: 'Status' },
  order_completed: { icon: <PackageCheck />, tone: 'bg-forest-100 text-forest', label: 'Completed' },
  csv_job_completed: { icon: <Layers />, tone: 'bg-muted text-ink-600', label: 'Data merge' },
  password_reset: { icon: <KeyRound />, tone: 'bg-muted text-ink-600', label: 'Security' },
  welcome: { icon: <Sparkles />, tone: 'bg-copper-100 text-copper-700', label: 'Welcome' },
};
const FALLBACK = { icon: <Info />, tone: 'bg-muted text-ink-600', label: 'Update' };

function dayKey(d: string) {
  const x = new Date(d);
  return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
}
function dayLabel(d: string) {
  const date = new Date(d);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(d) === dayKey(today.toISOString())) return 'Today';
  if (dayKey(d) === dayKey(yesterday.toISOString())) return 'Yesterday';
  return formatDate(date);
}

export default function NotificationsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const listKey = [...qk.notifications, 'page', filter, page];
  const q = useQuery({
    queryKey: listKey,
    queryFn: () => fetchPage<Notification>('/notifications', { unread: filter === 'unread' ? 'true' : undefined, page, limit: 20 }),
    placeholderData: keepPreviousData,
  });
  const unread = useQuery({ queryKey: qk.unread, queryFn: () => get<{ count: number }>('/notifications/unread-count') });
  const unreadCount = unread.data?.count ?? 0;

  const invalidate = () => qc.invalidateQueries({ queryKey: qk.notifications });
  const markRead = useMutation({
    mutationFn: (id: string) => patch(`/notifications/${id}/read`),
    // Optimistic: the dot disappears immediately; the server answer reconciles on settle.
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: listKey });
      const prev = qc.getQueryData<Paged<Notification>>(listKey);
      if (prev) qc.setQueryData<Paged<Notification>>(listKey, { ...prev, data: prev.data.map((n) => (n._id === id ? { ...n, readAt: new Date().toISOString() } : n)) });
      const prevCount = qc.getQueryData<{ count: number }>(qk.unread);
      if (prevCount) qc.setQueryData(qk.unread, { count: Math.max(0, prevCount.count - 1) });
      return { prev, prevCount };
    },
    onError: (e, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(listKey, ctx.prev);
      if (ctx?.prevCount) qc.setQueryData(qk.unread, ctx.prevCount);
      toast.error(errorMessage(e, 'Could not mark as read'));
    },
    onSettled: invalidate,
  });
  const markAll = useMutation({
    mutationFn: () => post('/notifications/read-all'),
    onSuccess: () => toast.success(unreadCount ? `${unreadCount} notification${unreadCount === 1 ? '' : 's'} marked as read` : 'All caught up'),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: invalidate,
  });

  const groups = useMemo(() => {
    const out: { key: string; label: string; items: Notification[] }[] = [];
    for (const n of q.data?.data ?? []) {
      const k = dayKey(n.createdAt);
      const last = out[out.length - 1];
      if (last && last.key === k) last.items.push(n);
      else out.push({ key: k, label: dayLabel(n.createdAt), items: [n] });
    }
    return out;
  }, [q.data]);

  function open(n: Notification) {
    if (!n.readAt) markRead.mutate(n._id);
    if (n.link) navigate(n.link);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title="Notifications"
        description="Order status changes, proofs ready for review, payments and invoices."
        actions={
          <Button variant="outline" size="sm" onClick={() => markAll.mutate()} loading={markAll.isPending} disabled={!unreadCount}>
            <CheckCheck /> Mark all read
          </Button>
        }
      />
      <ChipFilter
        className="mb-4"
        value={filter}
        onChange={(v) => {
          setFilter(v);
          setPage(1);
        }}
        options={[
          { value: 'all', label: 'All' },
          { value: 'unread', label: 'Unread', count: unread.data ? unreadCount : undefined },
        ]}
      />
      {q.isLoading ? (
        <div className="space-y-6" aria-busy="true">
          {[0, 1].map((g) => (
            <div key={g} className="space-y-2">
              <Skeleton className="h-3 w-20" />
              <Card className="divide-y overflow-hidden">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex gap-3 p-4">
                    <Skeleton className="h-9 w-9 shrink-0 rounded-lg" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-4 w-2/5" />
                      <Skeleton className="h-3 w-4/5" />
                    </div>
                  </div>
                ))}
              </Card>
            </div>
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title={filter === 'unread' ? 'You are all caught up' : 'No notifications yet'}
          description={filter === 'unread' ? 'No unread notifications. New updates on your orders will show up here.' : 'We will let you know here (and by email, if enabled) whenever something happens on your orders.'}
          action={
            filter === 'unread' ? (
              <Button variant="outline" onClick={() => setFilter('all')}>
                Show all notifications
              </Button>
            ) : (
              <Button asChild variant="outline">
                <Link to="/dashboard/settings">Email preferences</Link>
              </Button>
            )
          }
        />
      ) : (
        <>
          <div className={cn('space-y-6 transition-opacity', q.isFetching && !markRead.isPending && 'opacity-70')}>
            {groups.map((g) => (
              <section key={g.key} aria-labelledby={`day-${g.key}`}>
                <h2 id={`day-${g.key}`} className="eyebrow mb-2">
                  {g.label}
                </h2>
                <Card className="divide-y overflow-hidden">
                  {g.items.map((n) => {
                    const meta = TYPE_META[n.type] ?? FALLBACK;
                    const isUnread = !n.readAt;
                    return (
                      <div key={n._id} className={cn('group relative flex gap-3 p-4 transition-colors', isUnread ? 'bg-copper-100/30' : 'hover:bg-paper-50')}>
                        <span className={cn('relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg [&_svg]:h-4 [&_svg]:w-4', meta.tone)} aria-hidden>
                          {meta.icon}
                          {isUnread && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-copper ring-2 ring-card" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                            {n.link ? (
                              <button onClick={() => open(n)} className={cn('text-left text-sm after:absolute after:inset-0 hover:text-copper-700 focus-visible:outline-none focus-visible:after:rounded-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring', isUnread && 'font-semibold')}>
                                {n.title}
                              </button>
                            ) : (
                              <span className={cn('text-sm', isUnread && 'font-semibold')}>{n.title}</span>
                            )}
                            <span className="font-mono text-[10px] text-muted-foreground" title={formatDate(n.createdAt, true)}>
                              {isUnread && <span className="sr-only">Unread · </span>}
                              {relativeTime(n.createdAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-sm text-muted-foreground">{n.message}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-3">
                            <span className="font-mono text-[10px] uppercase tracking-wider text-ink-400">{meta.label}</span>
                            {isUnread && (
                              <button
                                onClick={() => markRead.mutate(n._id)}
                                className="relative z-10 inline-flex items-center gap-1 rounded text-xs font-medium text-ink-600 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <Check className="h-3.5 w-3.5" /> Mark read
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </Card>
              </section>
            ))}
          </div>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
