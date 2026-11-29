/** Notifications: list (all / unread), mark one read, mark all read. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, CheckCheck } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { errorMessage, patch, post } from '@/services/api';
import { cn, formatDate } from '@/lib/utils';
import type { Notification } from '@/types/api';
import { fetchPage, qk, relativeTime } from '@/components/dashboard/lib';
import { ChipFilter, Pagination } from '@/components/dashboard/ui';

export default function NotificationsPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: [...qk.notifications, 'page', filter, page],
    queryFn: () => fetchPage<Notification>('/notifications', { unread: filter === 'unread' ? 'true' : undefined, page, limit: 20 }),
    placeholderData: keepPreviousData,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: qk.notifications });
  const markRead = useMutation({ mutationFn: (id: string) => patch(`/notifications/${id}/read`), onSettled: invalidate, onError: (e) => toast.error(errorMessage(e)) });
  const markAll = useMutation({
    mutationFn: () => post('/notifications/read-all'),
    onSuccess: () => toast.success('All notifications marked as read'),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: invalidate,
  });

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title="Notifications"
        description="Order status changes, proofs ready for review, payments and invoices."
        actions={
          <Button variant="outline" size="sm" onClick={() => markAll.mutate()} loading={markAll.isPending}>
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
          { value: 'unread', label: 'Unread' },
        ]}
      />
      {q.isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState icon={<Bell className="h-5 w-5" />} title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'} description="We will let you know here (and by email, if enabled) whenever something happens on your orders." />
      ) : (
        <>
          <Card className={cn('divide-y overflow-hidden', q.isFetching && 'opacity-70')}>
            {q.data.data.map((n) => (
              <div key={n._id} className={cn('flex gap-3 p-4', !n.readAt && 'bg-copper-100/30')}>
                <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-ink-300/40' : 'bg-copper')} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className={cn('text-sm', !n.readAt && 'font-semibold')}>{n.title}</span>
                    <span className="font-mono text-[10px] text-muted-foreground" title={formatDate(n.createdAt, true)}>
                      {relativeTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground">{n.message}</p>
                  <div className="mt-2 flex flex-wrap gap-3">
                    {n.link && (
                      <Link to={n.link} onClick={() => !n.readAt && markRead.mutate(n._id)} className="text-xs font-semibold text-copper-700 hover:underline">
                        Open →
                      </Link>
                    )}
                    {!n.readAt && (
                      <button onClick={() => markRead.mutate(n._id)} className="inline-flex items-center gap-1 text-xs font-medium text-ink-600 hover:text-ink">
                        <Check className="h-3.5 w-3.5" /> Mark read
                      </button>
                    )}
                    <span className="font-mono text-[10px] uppercase text-ink-300">{n.type}</span>
                  </div>
                </div>
              </div>
            ))}
          </Card>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
