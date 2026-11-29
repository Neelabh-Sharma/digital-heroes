/** Paginated audit log viewer (GET /admin/audit-logs?page=). */
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/card';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage } from '@/services/api';
import { formatDate } from '@/lib/utils';
import type { AuditLogEntry } from '@/types/api';
import { fetchPage, qk } from '@/components/dashboard/lib';
import { Pagination, TableSkeleton } from '@/components/dashboard/ui';

export function AuditLogTable() {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: [...qk.admin, 'audit', page], queryFn: () => fetchPage<AuditLogEntry>('/admin/audit-logs', { page, limit: 25 }), placeholderData: keepPreviousData });
  if (q.isLoading) return <TableSkeleton rows={8} cols={4} />;
  if (q.isError) return <p className="text-sm text-red-700">{errorMessage(q.error)}</p>;
  if (!q.data?.data.length) return <p className="text-sm text-muted-foreground">No audit entries yet.</p>;
  return (
    <div>
      <div className={`-mx-4 sm:-mx-5 ${q.isFetching ? 'opacity-70' : ''}`}>
        <Table>
          <THead>
            <TR>
              <TH>When</TH>
              <TH>Actor</TH>
              <TH>Action</TH>
              <TH>Entity</TH>
              <TH>Summary</TH>
            </TR>
          </THead>
          <TBody>
            {q.data.data.map((a) => {
              const actor = a.actor && typeof a.actor === 'object' ? a.actor : undefined;
              return (
                <TR key={a._id}>
                  <TD className="whitespace-nowrap font-mono text-xs">{formatDate(a.createdAt, true)}</TD>
                  <TD className="min-w-[140px]">
                    <div className="text-sm">{actor?.name ?? (a.actorRole === 'system' ? 'System' : '-')}</div>
                    <div className="font-mono text-[10px] uppercase text-muted-foreground">{a.actorRole}</div>
                  </TD>
                  <TD>
                    <Badge variant={a.action.includes('download') ? 'info' : a.action.includes('approve') ? 'forest' : 'outline'} className="normal-case tracking-normal">
                      {a.action}
                    </Badge>
                  </TD>
                  <TD className="whitespace-nowrap font-mono text-xs">
                    {a.entityType}
                    {a.entityId ? ` …${String(a.entityId).slice(-6)}` : ''}
                  </TD>
                  <TD className="min-w-[220px] text-sm text-ink-600">{a.summary ?? '-'}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </div>
      <Pagination meta={q.data.meta} onPage={setPage} />
    </div>
  );
}
