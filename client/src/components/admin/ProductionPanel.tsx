/**
 * Production files for one order (GET /production/orders/:orderId).
 * Files exist only for items with an approved proof; downloads go through the server, which re-checks
 * approval, counts the download and writes an audit entry before returning a short-lived signed URL.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Factory, Lock, LockOpen, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { ProofBadge } from '@/components/common/StatusBadge';
import { Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage, get, post } from '@/services/api';
import { formatDate } from '@/lib/utils';
import type { ProductionFile, ProductionStatus } from '@/types/api';
import { formatBytes, openSignedUrl, qk } from '@/components/dashboard/lib';

const KIND_LABEL: Record<ProductionFile['kind'], string> = {
  print_pdf: 'Print PDF',
  print_png: 'Print PNG',
  vdp_zip: 'VDP ZIP',
  vdp_pdf: 'VDP PDF',
  job_ticket: 'Job ticket',
};

export function useProductionStatus(orderId: string) {
  return useQuery({
    queryKey: [...qk.production, 'order', orderId],
    queryFn: () => get<ProductionStatus>(`/production/orders/${orderId}`),
    enabled: !!orderId,
  });
}

export function ProductionPanel({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const q = useProductionStatus(orderId);
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: qk.production });
    qc.invalidateQueries({ queryKey: qk.order(orderId) });
  };
  const genAll = useMutation({
    mutationFn: () => post(`/production/orders/${orderId}/generate`),
    onSuccess: () => {
      toast.success('Production file generation started', { description: 'Files appear here when rendering finishes.' });
      invalidate();
      setTimeout(invalidate, 4000);
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not generate files')),
  });
  const genItem = useMutation({
    mutationFn: (itemId: string) => post(`/production/items/${itemId}/generate`),
    onSuccess: () => {
      toast.success('Regenerating files for this item');
      invalidate();
      setTimeout(invalidate, 4000);
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not generate files')),
  });

  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.isError) return <p className="text-sm text-red-700">{errorMessage(q.error, 'Could not load production status')}</p>;
  const s = q.data!;
  const unlocked = s.items.filter((i) => !i.locked).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {s.productionReady ? (
          <Badge variant="forest">
            <LockOpen className="h-3 w-3" /> Production ready
          </Badge>
        ) : (
          <Badge variant="warning">
            <Lock className="h-3 w-3" /> Awaiting approvals
          </Badge>
        )}
        <span className="text-xs text-muted-foreground">
          {unlocked}/{s.items.length} items unlocked
        </span>
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => q.refetch()} aria-label="Refresh production status">
            <RefreshCw className={q.isFetching ? 'animate-spin' : ''} />
          </Button>
          <Button size="sm" variant="dark" disabled={!unlocked} loading={genAll.isPending} onClick={() => genAll.mutate()}>
            <Factory /> Generate files
          </Button>
        </div>
      </div>

      {s.items.map((it) => (
        <div key={it.orderItemId} className="overflow-hidden rounded-lg border">
          <div className="flex flex-wrap items-center gap-2 bg-paper-50 px-3 py-2.5">
            <span className="rounded bg-ink px-1.5 py-0.5 font-mono text-[10px] text-paper">L{it.lineNumber}</span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{it.productName}</span>
            <ProofBadge state={it.proofState} />
            {it.locked ? (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-amber-700">
                <Lock className="h-3 w-3" /> Locked
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-forest">
                <LockOpen className="h-3 w-3" /> Unlocked
              </span>
            )}
            {!it.locked && (
              <Button variant="outline" size="sm" className="h-7" loading={genItem.isPending && genItem.variables === it.orderItemId} onClick={() => genItem.mutate(it.orderItemId)}>
                Regenerate
              </Button>
            )}
          </div>
          {it.locked && it.reason && <p className="border-t px-3 py-2 text-xs text-amber-800">{it.reason}</p>}
          {it.files.length > 0 ? (
            <Table>
              <THead>
                <TR>
                  <TH>File</TH>
                  <TH>Kind</TH>
                  <TH>DPI</TH>
                  <TH>Bleed</TH>
                  <TH>Trim size</TH>
                  <TH>Size</TH>
                  <TH>Generated</TH>
                  <TH className="text-right">Download</TH>
                </TR>
              </THead>
              <TBody>
                {it.files.map((f) => (
                  <TR key={f._id}>
                    <TD className="max-w-[260px] truncate font-mono text-xs" title={f.fileName}>
                      {f.fileName}
                    </TD>
                    <TD>
                      <Badge variant="outline">{KIND_LABEL[f.kind] ?? f.kind}</Badge>
                    </TD>
                    <TD className="font-mono text-xs">{f.dpi ?? '-'}</TD>
                    <TD className="font-mono text-xs">{f.bleedMm != null ? `${f.bleedMm} mm` : '-'}</TD>
                    <TD className="whitespace-nowrap font-mono text-xs">{f.widthMm && f.heightMm ? `${f.widthMm}×${f.heightMm} mm` : '-'}</TD>
                    <TD className="whitespace-nowrap font-mono text-xs">
                      {formatBytes(f.sizeBytes)}
                      {f.pageCount ? ` · ${f.pageCount}p` : ''}
                    </TD>
                    <TD className="whitespace-nowrap font-mono text-xs">{formatDate(f.generatedAt, true)}</TD>
                    <TD className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          await openSignedUrl(() => get<{ url: string; fileName: string }>(`/production/files/${f._id}/download`), 'production file');
                          invalidate();
                        }}
                      >
                        <Download /> {f.downloadCount ? `(${f.downloadCount})` : ''}
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          ) : (
            !it.locked && <p className="border-t px-3 py-2 text-xs text-muted-foreground">No files generated yet.</p>
          )}
        </div>
      ))}
    </div>
  );
}
