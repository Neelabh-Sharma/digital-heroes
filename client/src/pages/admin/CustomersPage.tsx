/** Customers: search, sortable list with order counts / spend, mobile cards, detail drawer (GET /admin/customers). */
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronRight, Search, Users, X } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Badge, Card, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage } from '@/services/api';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import { fetchPage, qk, useDebounced } from '@/components/dashboard/lib';
import { Pagination, TableSkeleton } from '@/components/dashboard/ui';
import { CustomerDrawer } from '@/components/admin/CustomerDrawer';
import type { AdminCustomer } from '@/components/admin/adminTypes';
import { SortTH, useSortedRows } from '@/components/admin/adminUi';
import { initials } from '@/components/dashboard/UserMenu';

type SortKey = 'name' | 'company' | 'orders' | 'spend' | 'joined';
const SORT: Record<SortKey, (c: AdminCustomer) => string | number | undefined> = {
  name: (c) => c.name,
  company: (c) => c.company || undefined,
  orders: (c) => c.orderCount,
  spend: (c) => c.totalSpent,
  joined: (c) => (c.createdAt ? new Date(c.createdAt).getTime() : undefined),
};

export default function AdminCustomersPage() {
  const [search, setSearch] = useState('');
  const q = useDebounced(search, 350);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AdminCustomer | null>(null);
  const list = useQuery({
    queryKey: [...qk.admin, 'customers', q, page],
    queryFn: () => fetchPage<AdminCustomer>('/admin/customers', { q, page, limit: 25 }),
    placeholderData: keepPreviousData,
  });
  const { sorted, sort, toggle } = useSortedRows<AdminCustomer, SortKey>(list.data?.data ?? [], SORT, { key: 'joined', dir: 'desc' });

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Operations" title="Customers" description="Accounts, order history and lifetime spend. Select a customer to see their recent jobs or manage access." />
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Name, email or company…"
            className="pl-9 pr-9"
            aria-label="Search customers"
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-ink-400 hover:bg-muted" aria-label="Clear search">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {list.data && (
          <span className="font-mono text-[11px] text-muted-foreground sm:ml-auto" aria-live="polite">
            {list.data.meta.total} customer{list.data.meta.total === 1 ? '' : 's'}
          </span>
        )}
      </div>
      {list.isLoading ? (
        <>
          <Card className="hidden md:block">
            <TableSkeleton rows={8} cols={6} />
          </Card>
          <div className="space-y-2 md:hidden">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[76px] rounded-xl" />
            ))}
          </div>
        </>
      ) : list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.data.length ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title={q ? 'No customers match' : 'No customers yet'}
          description={q ? `Nothing found for “${q}”. Try part of the email or company name.` : 'Customer accounts appear here once people register or check out.'}
          action={
            q ? (
              <Button variant="outline" size="sm" onClick={() => setSearch('')}>
                Clear search
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <Card className={cn('hidden overflow-hidden transition-opacity md:block', list.isFetching && 'opacity-70')}>
            <div className="relative w-full overflow-x-auto">
              <table className="w-full text-sm">
                <THead>
                  <TR className="hover:bg-transparent">
                    <SortTH label="Customer" sortKey="name" sort={sort} onSort={toggle} />
                    <SortTH label="Company" sortKey="company" sort={sort} onSort={toggle} />
                    <SortTH label="Orders" sortKey="orders" sort={sort} onSort={toggle} align="right" />
                    <SortTH label="Spend" sortKey="spend" sort={sort} onSort={toggle} align="right" />
                    <TH>Status</TH>
                    <SortTH label="Joined" sortKey="joined" sort={sort} onSort={toggle} />
                    <TH className="w-8">
                      <span className="sr-only">Open</span>
                    </TH>
                  </TR>
                </THead>
                <TBody>
                  {sorted.map((c) => (
                    <TR key={c._id ?? c.id} className="group cursor-pointer" onClick={() => setSelected(c)}>
                      <TD className="min-w-[220px]">
                        <button type="button" className="flex items-center gap-3 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={(e) => (e.stopPropagation(), setSelected(c))}>
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-ink font-mono text-[11px] text-paper">{initials(c.name)}</span>
                          <span className="min-w-0">
                            <span className="block text-sm font-medium group-hover:text-copper-700">{c.name}</span>
                            <span className="block max-w-[240px] truncate text-xs text-muted-foreground">{c.email}</span>
                          </span>
                        </button>
                      </TD>
                      <TD className="text-sm">{c.company || <span className="text-muted-foreground">-</span>}</TD>
                      <TD className="text-right font-mono text-sm">{c.orderCount ?? '-'}</TD>
                      <TD className="whitespace-nowrap text-right font-semibold tabular-nums">{c.totalSpent != null ? formatMoney(c.totalSpent) : '-'}</TD>
                      <TD>
                        <Badge variant={c.isActive === false ? 'danger' : 'forest'}>{c.isActive === false ? 'Inactive' : 'Active'}</Badge>
                      </TD>
                      <TD className="whitespace-nowrap font-mono text-xs">{formatDate(c.createdAt)}</TD>
                      <TD className="pl-0 pr-3">
                        <ChevronRight className="h-4 w-4 text-ink-300 transition-transform group-hover:translate-x-0.5" aria-hidden />
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </table>
            </div>
          </Card>

          <ul className={cn('space-y-2 transition-opacity md:hidden', list.isFetching && 'opacity-70')}>
            {sorted.map((c) => (
              <li key={c._id ?? c.id}>
                <button type="button" onClick={() => setSelected(c)} className="flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-ink font-mono text-xs text-paper">{initials(c.name)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{c.name}</span>
                      {c.isActive === false && <Badge variant="danger">Inactive</Badge>}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{c.company ? `${c.company} · ` : ''}{c.email}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular-nums">{c.totalSpent != null ? formatMoney(c.totalSpent) : '-'}</span>
                    <span className="block font-mono text-[10px] text-muted-foreground">{c.orderCount ?? 0} orders</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pagination meta={list.data.meta} onPage={setPage} />
        </>
      )}
      <CustomerDrawer customer={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
