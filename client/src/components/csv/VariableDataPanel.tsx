/**
 * Variable-data (CSV) workflow inside the designer:
 *   1. add {{placeholder}} tokens to text           4. stats + paginated rows with issue codes
 *   2. upload CSV (POST /csv/jobs, saved design)   5. server previews of up to 3 rows
 *   3. map columns (PATCH /csv/jobs/:id/mapping)   6. attach to the cart line (csvJobId, qty = valid rows)
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Link2, Link2Off, Loader2, RefreshCw, Sparkles, UploadCloud } from 'lucide-react';
import { errorMessage, patch, post, upload } from '@/services/api';
import type { CsvJob, CsvRow } from '@/types/api';
import { useDesigner } from '@/hooks/useDesignerStore';
import { designPlaceholders } from '@/utils/designText';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/misc';
import { Section } from '@/components/designer/controls';
import { PlaceholderButtons } from './PlaceholderButtons';
import { CsvMappingTable, initialMappingDraft, type MappingDraft } from './CsvMappingTable';
import { CsvRowsTable } from './CsvRowsTable';
import { cn } from '@/lib/utils';

const MAX_CSV_BYTES = 5 * 1024 * 1024;

export interface VariableDataPanelProps {
  /** suggested tokens for this product (template placeholders + product defaults) */
  tokens: string[];
  job: CsvJob | null;
  onJob: (job: CsvJob | null) => void;
  attachedJobId: string | null;
  onAttach: (job: CsvJob) => void;
  onDetach: () => void;
  /** saves the design if needed; resolves to the design id (null when saving failed) */
  ensureSaved: () => Promise<string | null>;
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'good' | 'bad' | 'warn' }) {
  return (
    <div className={cn('rounded-md border px-2 py-1.5', tone === 'good' && 'border-forest/30 bg-forest-100/50', tone === 'bad' && value > 0 && 'border-red-200 bg-red-50', tone === 'warn' && value > 0 && 'border-amber-200 bg-amber-50')}>
      <p className="font-mono text-base font-semibold tabular-nums leading-none">{value}</p>
      <p className="mt-1 font-mono text-[9px] uppercase tracking-wider text-ink-400">{label}</p>
    </div>
  );
}

export function VariableDataPanel({ tokens, job, onJob, attachedJobId, onAttach, onDetach, ensureSaved }: VariableDataPanelProps) {
  const elements = useDesigner((s) => s.elements);
  const setPreviewVars = useDesigner((s) => s.setPreviewVars);
  const placeholders = useMemo(() => designPlaceholders(elements), [elements]);
  const allTokens = useMemo(() => Array.from(new Set([...tokens, ...placeholders])), [tokens, placeholders]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [draft, setDraft] = useState<MappingDraft | null>(job ? initialMappingDraft(job) : null);
  const [validating, setValidating] = useState(false);
  const [selectedRows, setSelectedRows] = useState<number[]>([]);
  const [previews, setPreviews] = useState<{ rowIndex: number; url: string }[] | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [shownRow, setShownRow] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(job ? initialMappingDraft(job) : null);
    // only when a different job arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?._id]);
  // clear canvas preview values when leaving the panel
  useEffect(() => () => setPreviewVars(null), [setPreviewVars]);

  const validated = job && job.status !== 'uploaded';
  const stale = job && (placeholders.some((p) => !job.placeholders.includes(p)) || job.placeholders.some((p) => !placeholders.includes(p)));
  const attached = !!job && attachedJobId === job._id;

  const onFile = async (file: File) => {
    setError(null);
    if (!/\.csv$/i.test(file.name)) return setError('Please choose a .csv file (UTF-8, first row = column headers).');
    if (file.size > MAX_CSV_BYTES) return setError('CSV files are limited to 5 MB.');
    if (!placeholders.length) return setError('Add at least one {{placeholder}} to a text element first.');
    const designId = await ensureSaved();
    if (!designId) return;
    const form = new FormData();
    form.append('designId', designId);
    form.append('file', file);
    setUploadPct(0);
    try {
      const created = await upload<CsvJob>('/csv/jobs', form, setUploadPct);
      onJob(created);
      setPreviews(null);
      setSelectedRows([]);
      setShownRow(null);
      setPreviewVars(null);
      if (attachedJobId) onDetach();
      toast.success(`${created.stats.total || 'CSV'} rows read - check the column mapping`);
    } catch (err) {
      setError(errorMessage(err, 'CSV upload failed'));
    } finally {
      setUploadPct(null);
    }
  };

  const validate = async () => {
    if (!job || !draft) return;
    setError(null);
    setValidating(true);
    try {
      // the server validates overflow against the SAVED design, so save edits first
      if (!(await ensureSaved())) return;
      const next = await patch<CsvJob>(`/csv/jobs/${job._id}/mapping`, { mapping: draft.mapping, uniqueColumn: draft.uniqueColumn, requiredPlaceholders: draft.requiredPlaceholders });
      onJob(next);
      setPreviews(null);
      if (attached) onAttach(next);
      toast[next.stats.invalid ? 'warning' : 'success'](`${next.stats.valid} valid / ${next.stats.invalid} invalid rows`);
    } catch (err) {
      setError(errorMessage(err, 'Validation failed'));
    } finally {
      setValidating(false);
    }
  };

  const preview = async () => {
    if (!job) return;
    setPreviewing(true);
    setError(null);
    try {
      const res = await post<{ previews: { rowIndex: number; url: string }[] }>(`/csv/jobs/${job._id}/preview`, selectedRows.length ? { rows: selectedRows } : {});
      setPreviews(res.previews);
    } catch (err) {
      setError(errorMessage(err, 'Preview failed'));
    } finally {
      setPreviewing(false);
    }
  };

  const showRow = (row: CsvRow | null) => {
    if (!row || !job) {
      setShownRow(null);
      setPreviewVars(null);
      return;
    }
    const vars: Record<string, string> = {};
    for (const [ph, col] of Object.entries(job.mapping ?? {})) vars[ph] = row.data[col] ?? '';
    setShownRow(row.rowIndex);
    setPreviewVars(vars);
  };

  return (
    <div>
      <Section title="1 · Placeholders">
        <p className="text-[11px] leading-relaxed text-muted-foreground">Each CSV row produces one print with these tokens replaced - e.g. a bib number and rider name.</p>
        <PlaceholderButtons tokens={allTokens} />
        <p className="font-mono text-[10px] text-ink-400">In this design: {placeholders.length ? placeholders.map((p) => `{{${p}}}`).join(' ') : 'none yet'}</p>
      </Section>

      <Section title="2 · Data file">
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void onFile(f);
          }}
        />
        {uploadPct != null ? (
          <div className="space-y-1.5 rounded-lg border bg-paper-50 p-3">
            <p className="flex items-center gap-1.5 text-xs">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-copper" /> Uploading & parsing…
            </p>
            <Progress value={uploadPct} />
          </div>
        ) : job ? (
          <div className="flex items-center gap-2.5 rounded-lg border bg-card p-2.5">
            <FileSpreadsheet className="h-5 w-5 shrink-0 text-forest" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">{job.originalName}</p>
              <p className="font-mono text-[10px] text-ink-400">
                {job.stats.total} rows · {job.columns.length} columns · {job.status}
              </p>
            </div>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => fileRef.current?.click()}>
              Replace
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed border-ink-300/60 bg-paper-50 px-3 py-5 text-center hover:border-copper hover:bg-copper-100/30"
          >
            <UploadCloud className="h-5 w-5 text-copper" />
            <span className="text-xs font-semibold">Upload CSV</span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-ink-400">UTF-8 · header row · max 5 MB</span>
          </button>
        )}
        {stale && (
          <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
            <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
            The design's placeholders changed since this CSV was uploaded. Upload it again so every token can be mapped.
          </p>
        )}
      </Section>

      {job && draft && (
        <Section title="3 · Column mapping">
          <CsvMappingTable job={job} draft={draft} onChange={setDraft} />
          <Button className="w-full" variant={validated ? 'outline' : 'default'} onClick={validate} loading={validating}>
            {validated ? <RefreshCw /> : <CheckCircle2 />} {validated ? 'Re-validate rows' : 'Validate all rows'}
          </Button>
        </Section>
      )}

      {job && validated && (
        <Section title="4 · Results">
          <div className="grid grid-cols-3 gap-1.5">
            <Stat label="Valid" value={job.stats.valid} tone="good" />
            <Stat label="Invalid" value={job.stats.invalid} tone="bad" />
            <Stat label="Total" value={job.stats.total} />
            <Stat label="Missing" value={job.stats.missing} tone="bad" />
            <Stat label="Duplicates" value={job.stats.duplicates} tone="bad" />
            <Stat label="Overflow" value={job.stats.overflow} tone="warn" />
          </div>
          <CsvRowsTable
            job={job}
            selected={selectedRows}
            onToggle={(i) => setSelectedRows((s) => (s.includes(i) ? s.filter((x) => x !== i) : s.length >= 3 ? s : [...s, i]))}
            onShowRow={showRow}
            shownRow={shownRow}
          />
          <Button variant="outline" className="w-full" onClick={preview} loading={previewing}>
            <Sparkles /> {selectedRows.length ? `Render ${selectedRows.length} selected row${selectedRows.length > 1 ? 's' : ''}` : 'Render first rows'}
          </Button>
          {previews && (
            <div className="grid grid-cols-1 gap-2">
              {previews.length === 0 && <p className="text-[11px] text-muted-foreground">No valid rows to preview.</p>}
              {previews.map((p) => (
                <a key={p.rowIndex} href={p.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border bg-paper-50">
                  <img src={p.url} alt={`Server preview of row ${p.rowIndex + 1}`} className="w-full object-contain" loading="lazy" />
                  <span className="block border-t px-2 py-1 font-mono text-[10px] text-ink-400">Row {p.rowIndex + 1} · watermarked proof</span>
                </a>
              ))}
            </div>
          )}
        </Section>
      )}

      {job && validated && (
        <Section title="5 · Use for this order">
          {attached ? (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-xs text-forest">
                <Link2 className="h-3.5 w-3.5" /> Attached - quantity set to {job.stats.valid} valid rows.
              </p>
              <Button variant="ghost" size="sm" onClick={onDetach}>
                <Link2Off /> Detach data
              </Button>
            </div>
          ) : (
            <Button className="w-full" onClick={() => onAttach(job)} disabled={job.stats.valid === 0 || !!stale}>
              <Link2 /> Attach {job.stats.valid} valid rows to cart line
            </Button>
          )}
          {job.stats.invalid > 0 && <p className="text-[11px] text-muted-foreground">Invalid rows are not printed. Fix them in your spreadsheet and upload again to include them.</p>}
        </Section>
      )}

      {error && (
        <div className="px-4 pb-4">
          <p role="alert" className="flex items-start gap-1.5 rounded-md bg-red-50 px-2.5 py-2 text-[11px] text-red-800">
            <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
            {error}
          </p>
        </div>
      )}
    </div>
  );
}
