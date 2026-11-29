import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { toast } from 'sonner';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/misc';
import { Skeleton } from '@/components/ui/card';
import { errorMessage, get, patch, post } from '@/services/api';
import { cn } from '@/lib/utils';
import type { Notification } from '@/types/api';
import { fetchPage, qk, relativeTime } from './lib';

/** Unread counter (polled every 30s) + dropdown of the latest notifications. */
export function NotificationBell({ dark }: { dark?: boolean }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();

  const unread = useQuery({
    queryKey: qk.unread,
    queryFn: () => get<{ count: number }>('/notifications/unread-count'),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const latest = useQuery({
    queryKey: [...qk.notifications, 'latest'],
    queryFn: () => fetchPage<Notification>('/notifications', { limit: 6, page: 1 }),
    enabled: open,
  });

  const markRead = useMutation({
    mutationFn: (id: string) => patch(`/notifications/${id}/read`),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
  const markAll = useMutation({
    mutationFn: () => post('/notifications/read-all'),
    onSuccess: () => toast.success('All notifications marked as read'),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });

  const count = unread.data?.count ?? 0;

  function openNotification(n: Notification) {
    if (!n.readAt) markRead.mutate(n._id);
    setOpen(false);
    if (n.link) navigate(n.link);
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          className={cn(
            'relative inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            dark ? 'text-paper hover:bg-ink-700' : 'text-ink-600 hover:bg-muted',
          )}
          aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}
        >
          <Bell className="h-[18px] w-[18px]" />
          {count > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-copper px-1 font-mono text-[10px] font-semibold text-paper ring-2 ring-background">
              {count > 99 ? '99+' : count}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2.5">
          <span className="eyebrow">Notifications</span>
          <button
            onClick={() => markAll.mutate()}
            disabled={!count || markAll.isPending}
            className="inline-flex items-center gap-1 text-xs font-semibold text-copper-700 hover:underline disabled:opacity-40 disabled:no-underline"
          >
            <CheckCheck className="h-3.5 w-3.5" /> Mark all read
          </button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          {latest.isLoading ? (
            <div className="space-y-2 p-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12" />
              ))}
            </div>
          ) : latest.isError ? (
            <p className="p-4 text-sm text-red-700">{errorMessage(latest.error)}</p>
          ) : !latest.data?.data.length ? (
            <p className="p-6 text-center text-sm text-muted-foreground">You are all caught up.</p>
          ) : (
            <ul>
              {latest.data.data.map((n) => (
                <li key={n._id}>
                  <button onClick={() => openNotification(n)} className="flex w-full gap-3 border-b px-3 py-2.5 text-left last:border-0 hover:bg-muted/60">
                    <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-copper')} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-sm', !n.readAt && 'font-semibold')}>{n.title}</span>
                      <span className="line-clamp-2 block text-xs text-muted-foreground">{n.message}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-ink-300">{relativeTime(n.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Link to="/dashboard/notifications" onClick={() => setOpen(false)} className="block border-t px-3 py-2.5 text-center text-xs font-semibold text-ink-600 hover:bg-muted/60">
          View all notifications
        </Link>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
