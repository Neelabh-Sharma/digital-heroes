/** Customers: search, list with order counts / spend, detail drawer (GET /admin/customers). */
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search, Users } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Badge, Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage } from '@/services/api';
import { formatDate, formatMoney } from '@/lib/utils';
import { fetchPage, qk, useDebounced } from '@/components/dashboard/lib';
import { Pagination, TableSkeleton } from '@/components/dashboard/ui';
import { CustomerDrawer } from '@/components/admin/CustomerDrawer';
import type { AdminCustomer } from '@/components/admin/adminTypes';
import { initials } from '@/components/dashboard/UserMenu';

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

  return (
    <div>
      <PageHeader eyebrow="Operations" title="Customers" description="Accounts, order history and lifetime spend." />
      <div className="relative mb-4 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
        <Input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Name, email or company…"
          className="pl-9"
          aria-label="Search customers"
        />
      </div>
      {list.isLoading ? (
        <Card>
          <TableSkeleton rows={8} />
        </Card>
      ) : list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.data.length ? (
        <EmptyState icon={<Users className="h-5 w-5" />} title={q ? 'No customers match' : 'No customers yet'} />
      ) : (
        <>
          <Card className={list.isFetching ? 'opacity-70' : ''}>
            <Table>
              <THead>
                <TR>
                  <TH>Customer</TH>
                  <TH>Company</TH>
                  <TH className="text-right">Orders</TH>
                  <TH className="text-right">Spend</TH>
                  <TH>Status</TH>
                  <TH>Joined</TH>
                </TR>
              </THead>
              <TBody>
                {list.data.data.map((c) => (
                  <TR key={c._id ?? c.id} className="cursor-pointer" onClick={() => setSelected(c)}>
                    <TD className="min-w-[200px]">
                      <button className="flex items-center gap-3 text-left" onClick={() => setSelected(c)}>
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-ink font-mono text-[11px] text-paper">{initials(c.name)}</span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium hover:text-copper-700">{c.name}</span>
                          <span className="block max-w-[220px] truncate text-xs text-muted-foreground">{c.email}</span>
                        </span>
                      </button>
                    </TD>
                    <TD className="text-sm">{c.company || '-'}</TD>
                    <TD className="text-right font-mono text-sm">{c.orderCount ?? '-'}</TD>
                    <TD className="whitespace-nowrap text-right font-semibold tabular-nums">{c.totalSpent != null ? formatMoney(c.totalSpent) : '-'}</TD>
                    <TD>
                      <Badge variant={c.isActive === false ? 'danger' : 'forest'}>{c.isActive === false ? 'Inactive' : 'Active'}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap font-mono text-xs">{formatDate(c.createdAt)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
          <Pagination meta={list.data.meta} onPage={setPage} />
        </>
      )}
      <CustomerDrawer customer={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
