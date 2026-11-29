/**
 * Paginated CSV rows (GET /csv/jobs/:id/rows?status=&page=) with issue codes highlighted per cell,
 * row selection for server previews (max 3) and "show on canvas" for a quick visual check.
 */
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Eye } from 'lucide-react';
import { getPage, errorMessage } from '@/services/api';
import type { CsvJob, CsvRow, CsvRowIssue } from '@/types/api';
import { Checkbox } from '@/components/ui/misc';
import { Skeleton } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export const ISSUE_LABEL: Record<CsvRowIssue['code'], string> = {
  MISSING_VALUE: 'Missing',
  DUPLICATE: 'Duplicate',
  TEXT_OVERFLOW: 'Overflow',
  TOO_LONG: 'Too long',
  INVALID_CHARACTERS: 'Bad chars',
  RENDER_FAILED: 'Render failed',
};

type Filter = 'all' | 'valid' | 'invalid';

export function CsvRowsTable({
  job,
  selected,
  onToggle,
  onShowRow,
  shownRow,
}: {
  job: CsvJob;
  selected: number[];
  onToggle: (rowIndex: number) => void;
  onShowRow: (row: CsvRow | null) => void;
  shownRow: number | null;
}) {
  const [filter, setFilter] = useState<Filter>(job.stats.invalid > 0 ? 'invalid' : 'all');
  const [page, setPage] = useState(1);
  const rows = useQuery({
    queryKey: ['designer', 'csv-rows', job._id, filter, page, job.stats.valid, job.stats.invalid, job.mapping],
    queryFn: () => getPage<CsvRow>(`/csv/jobs/${job._id}/rows`, { status: filter === 'all' ? undefined : filter, page, limit: 20 }),
    placeholderData: keepPreviousData,
  });
  // columns that feed a placeholder are shown first
  const mappedCols = Array.from(new Set(Object.values(job.mapping ?? {})));
  const cols = [...mappedCols, ...job.columns.filter((c) => !mappedCols.includes(c))].slice(0, 6);
  const placeholderFor = (col: string) => Object.entries(job.mapping ?? {}).find(([, c]) => c === col)?.[0];
  const cellIssues = (row: CsvRow, col: string) => row.issues.filter((i) => i.field === col || (i.field && job.mapping?.[i.field] === col));
  const meta = rows.data?.meta;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1 rounded-md bg-muted p-0.5" role="tablist">
        {(['all', 'valid', 'invalid'] as Filter[]).map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            onClick={() => {
              setFilter(f);
              setPage(1);
            }}
            className={cn('h-7 flex-1 rounded text-[11px] font-medium capitalize', filter === f ? 'bg-card shadow-sm' : 'text-ink-600 hover:text-ink')}
          >
            {f}
            <span className="ml-1 font-mono text-[10px] text-ink-400">{f === 'all' ? job.stats.total : f === 'valid' ? job.stats.valid : job.stats.invalid}</span>
          </button>
        ))}
      </div>
      {rows.isError ? (
        <p className="rounded-md bg-red-50 p-2 text-[11px] text-red-800">{errorMessage(rows.error)}</p>
      ) : !rows.data ? (
        <div className="space-y-1">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-7 w-full" />
          ))}
        </div>
      ) : rows.data.data.length === 0 ? (
        <p className="py-4 text-center text-[11px] text-muted-foreground">No {filter === 'all' ? '' : filter} rows.</p>
      ) : (
        <div className={cn('overflow-x-auto rounded-lg border', rows.isFetching && 'opacity-70')}>
          <table className="w-full text-[11px]">
            <thead className="bg-paper-50">
              <tr className="border-b">
                <th className="w-7 px-1.5" title="Select for server preview (max 3)" />
                <th className="px-1.5 py-1.5 text-left font-mono text-[10px] font-medium text-ink-400">#</th>
                {cols.map((c) => (
                  <th key={c} className="whitespace-nowrap px-2 py-1.5 text-left font-mono text-[10px] font-medium text-ink-400">
                    {c}
                    {placeholderFor(c) && <span className="ml-1 text-copper-700">{`{{${placeholderFor(c)}}}`}</span>}
                  </th>
                ))}
                <th className="px-2 py-1.5 text-left font-mono text-[10px] font-medium text-ink-400">Status</th>
                <th className="w-7" />
              </tr>
            </thead>
            <tbody>
              {rows.data.data.map((row) => {
                const rowLevel = row.issues.filter((i) => !i.field || !cols.some((c) => cellIssues(row, c).includes(i)));
                return (
                  <tr key={row._id} className={cn('border-b align-top last:border-0', shownRow === row.rowIndex && 'bg-copper-100/40')}>
                    <td className="px-1.5 py-1.5">
                      <Checkbox
                        checked={selected.includes(row.rowIndex)}
                        disabled={!selected.includes(row.rowIndex) && selected.length >= 3}
                        onCheckedChange={() => onToggle(row.rowIndex)}
                        aria-label={`Select row ${row.rowIndex + 1} for preview`}
                      />
                    </td>
                    <td className="px-1.5 py-1.5 font-mono text-ink-400">{row.rowIndex + 1}</td>
                    {cols.map((c) => {
                      const iss = cellIssues(row, c);
                      return (
                        <td key={c} className={cn('max-w-[140px] px-2 py-1.5', iss.length && 'bg-red-50')} title={iss.map((i) => i.message).join('\n') || undefined}>
                          <span className={cn('block truncate', !row.data[c] && 'italic text-ink-300')}>{row.data[c] || 'empty'}</span>
                          {iss.map((i) => (
                            <span key={i.code} className="mt-0.5 inline-block rounded bg-red-100 px-1 font-mono text-[9px] font-semibold uppercase text-red-700">
                              {ISSUE_LABEL[i.code] ?? i.code}
                            </span>
                          ))}
                        </td>
                      );
                    })}
                    <td className="px-2 py-1.5">
                      <span className={cn('font-mono text-[10px] font-semibold uppercase', row.status === 'valid' || row.status === 'generated' ? 'text-forest' : row.status === 'invalid' || row.status === 'failed' ? 'text-red-700' : 'text-ink-400')}>
                        {row.status}
                      </span>
                      {rowLevel.map((i, k) => (
                        <span key={k} className="block text-[10px] text-red-700" title={i.message}>
                          {ISSUE_LABEL[i.code] ?? i.code}
                        </span>
                      ))}
                      {row.warnings.map((w) => (
                        <span key={w} className="block text-[10px] text-amber-700">
                          {w}
                        </span>
                      ))}
                    </td>
                    <td className="px-1 py-1.5">
                      <button
                        type="button"
                        onClick={() => onShowRow(shownRow === row.rowIndex ? null : row)}
                        className={cn('rounded p-1 hover:bg-muted', shownRow === row.rowIndex ? 'text-copper' : 'text-ink-400')}
                        aria-label={`Show row ${row.rowIndex + 1} on canvas`}
                        title="Show on canvas"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {meta && meta.pages > 1 && (
        <div className="flex items-center justify-between font-mono text-[10px] text-ink-400">
          <span>
            Page {meta.page} / {meta.pages} · {meta.total} rows
          </span>
          <div className="flex gap-1">
            <button type="button" className="rounded border p-1 hover:bg-muted disabled:opacity-40" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
              <ChevronLeft className="h-3 w-3" />
            </button>
            <button type="button" className="rounded border p-1 hover:bg-muted disabled:opacity-40" disabled={page >= meta.pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
