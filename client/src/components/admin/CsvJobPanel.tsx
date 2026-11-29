/**
 * Variable-data (CSV) job attached to an order item: validation stats, process to per-row PDFs + ZIP,
 * download the ZIP. Polls while the background worker runs.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileArchive, Play } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/misc';
import { errorMessage, get, post } from '@/services/api';
import type { CsvJob } from '@/types/api';
import { openSignedUrl } from '@/components/dashboard/lib';

export function CsvJobPanel({ jobId, proofApproved }: { jobId: string; proofApproved: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['csv-job', jobId],
    queryFn: () => get<CsvJob>(`/csv/jobs/${jobId}`),
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      return s === 'queued' || s === 'processing' ? 2500 : false;
    },
  });
  const process = useMutation({
    mutationFn: () => post(`/csv/jobs/${jobId}/process`),
    onSuccess: () => {
      toast.success('CSV job queued for processing');
      qc.invalidateQueries({ queryKey: ['csv-job', jobId] });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not process CSV job')),
  });

  if (q.isLoading) return <Skeleton className="h-16" />;
  if (q.isError) return <p className="text-xs text-red-700">{errorMessage(q.error, 'CSV job unavailable')}</p>;
  const job = q.data!;
  const s = job.stats;
  const running = job.status === 'queued' || job.status === 'processing';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <FileArchive className="h-4 w-4 text-forest" />
        <span className="min-w-0 truncate text-sm font-medium">{job.originalName}</span>
        <Badge variant={job.status === 'completed' ? 'forest' : job.status === 'failed' ? 'danger' : running ? 'info' : 'muted'}>{job.status}</Badge>
      </div>
      <dl className="grid grid-cols-3 gap-2 font-mono text-[11px] sm:grid-cols-6">
        {[
          ['Rows', s.total],
          ['Valid', s.valid],
          ['Invalid', s.invalid],
          ['Dupes', s.duplicates],
          ['Overflow', s.overflow],
          ['Generated', s.generated],
        ].map(([k, v]) => (
          <div key={k as string} className="rounded border bg-card px-2 py-1">
            <dt className="text-[9px] uppercase tracking-wider text-muted-foreground">{k}</dt>
            <dd className={Number(v) > 0 && (k === 'Invalid' || k === 'Dupes' || k === 'Overflow') ? 'font-semibold text-red-700' : 'font-semibold'}>{v as number}</dd>
          </div>
        ))}
      </dl>
      {running && <Progress value={job.progress} />}
      {job.error && <p className="text-xs text-red-700">{job.error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!proofApproved || running} loading={process.isPending} onClick={() => process.mutate()} title={proofApproved ? undefined : 'Requires an approved proof'}>
          <Play /> {job.status === 'completed' ? 'Re-process' : 'Process rows'}
        </Button>
        <Button size="sm" variant="outline" disabled={!(job.hasZip || job.status === 'completed')} onClick={() => openSignedUrl(() => get<{ url: string }>(`/csv/jobs/${jobId}/download`), 'ZIP')}>
          <Download /> Download ZIP
        </Button>
        {!proofApproved && <span className="self-center text-xs text-muted-foreground">Processing unlocks after proof approval.</span>}
      </div>
    </div>
  );
}
