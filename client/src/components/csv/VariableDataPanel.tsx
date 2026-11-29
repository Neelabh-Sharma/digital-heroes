/**
 * Variable-data (CSV) workflow inside the designer, shown as a 4-step flow:
 *   (prep) add {{placeholder}} tokens to text
 *   1 Upload   - POST /csv/jobs (saves the design first); drag & drop or browse
 *   2 Map      - PATCH /csv/jobs/:id/mapping validates every row
 *   3 Preview  - stats + paginated rows with issue codes, "show on canvas", server previews (max 3)
 *   4 Confirm  - attach to the cart line (csvJobId, qty = valid rows)
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Braces, Check, CheckCircle2, FileSpreadsheet, Link2, Link2Off, Loader2, RefreshCw, Sparkles, UploadCloud } from 'lucide-react';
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

type Step = 'upload' | 'map' | 'preview' | 'confirm';
const STEPS: { key: Step; label: string }[] = [
  { key: 'upload', label: 'Upload' },
  { key: 'map', label: 'Map' },
  { key: 'preview', label: 'Preview' },
  { key: 'confirm', label: 'Confirm' },
];

function Stepper({ current, done }: { current: Step; done: Record<Step, boolean> }) {
  return (
    <ol className="grid grid-cols-4 border-b bg-paper-50 px-2 py-3" aria-label="Variable data steps">
      {STEPS.map((st, i) => {
        const active = st.key === current;
        const ok = done[st.key];
        return (
          <li key={st.key} className="relative flex flex-col items-center gap-1 text-center" aria-current={active ? 'step' : undefined}>
            {i > 0 && <span className={cn('absolute right-1/2 top-2.5 mr-3.5 h-px w-[calc(100%-28px)]', done[STEPS[i - 1].key] ? 'bg-forest/50' : 'bg-border')} aria-hidden />}
            <span
              className={cn(
                'relative flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] font-semibold transition-colors',
                ok ? 'bg-forest text-paper' : active ? 'bg-copper text-paper' : 'bg-card text-ink-400 ring-1 ring-border',
              )}
            >
              {ok ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            <span className={cn('text-[10px] font-medium leading-tight', active ? 'text-ink' : 'text-ink-400')}>
              {st.label}
              {ok && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ErrorNote({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-start gap-1.5 rounded-md bg-red-50 px-2.5 py-2 text-[11px] text-red-800">
      <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
      {message}
    </p>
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
  const [error, setError] = useState<{ at: 'upload' | 'map' | 'preview'; message: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);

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
    const fail = (message: string) => setError({ at: 'upload', message });
    if (!/\.csv$/i.test(file.name)) return fail(`"${file.name}" is not a .csv file. Export your sheet as CSV (UTF-8, first row = column headers).`);
    if (file.size > MAX_CSV_BYTES) return fail('CSV files are limited to 5 MB - split the list into smaller files.');
    if (!placeholders.length) return fail('Add at least one {{placeholder}} to a text element first.');
    const designId = await ensureSaved();
    if (!designId) return fail('The design has to be saved before data can be attached - fix the pre-flight errors first.');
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
      setError({ at: 'upload', message: errorMessage(err, 'CSV upload failed') });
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
      if (!(await ensureSaved())) {
        setError({ at: 'map', message: 'Save failed - fix the pre-flight errors, then validate again.' });
        return;
      }
      const next = await patch<CsvJob>(`/csv/jobs/${job._id}/mapping`, { mapping: draft.mapping, uniqueColumn: draft.uniqueColumn, requiredPlaceholders: draft.requiredPlaceholders });
      onJob(next);
      setPreviews(null);
      if (attached) onAttach(next);
      toast[next.stats.invalid ? 'warning' : 'success'](`${next.stats.valid} valid / ${next.stats.invalid} invalid rows`);
    } catch (err) {
      setError({ at: 'map', message: errorMessage(err, 'Validation failed') });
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
      setError({ at: 'preview', message: errorMessage(err, 'Preview failed') });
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

  const done: Record<Step, boolean> = { upload: !!job, map: !!validated, preview: !!validated && (!!previews?.length || shownRow != null), confirm: attached };
  const current: Step = !job ? 'upload' : !validated ? 'map' : attached ? 'confirm' : done.preview ? 'confirm' : 'preview';
  const unmapped = job && draft ? job.placeholders.filter((p) => !draft.mapping[p]) : [];

  return (
    <div>
      <Stepper current={current} done={done} />
      <Section title="Before you start · placeholders">
        <p className="text-[11px] leading-relaxed text-muted-foreground">Each CSV row produces one print with these tokens replaced - e.g. a bib number and rider name.</p>
        <PlaceholderButtons tokens={allTokens} />
        <p className="font-mono text-[10px] text-ink-400">In this design: {placeholders.length ? placeholders.map((p) => `{{${p}}}`).join(' ') : 'none yet'}</p>
      </Section>

      <Section title="1 · Upload your list">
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
        ) : !placeholders.length ? (
          <div className="flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed border-ink-300/40 bg-paper-50 px-3 py-5 text-center">
            <Braces className="h-5 w-5 text-ink-400" />
            <span className="text-xs font-semibold text-ink-600">Add a placeholder first</span>
            <span className="max-w-[220px] text-[11px] leading-relaxed text-muted-foreground">Click a token above (e.g. bib or name) so each CSV row has somewhere to go.</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void onFile(f);
            }}
            className={cn(
              'flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed bg-paper-50 px-3 py-5 text-center transition-colors hover:border-copper hover:bg-copper-100/30',
              dragOver ? 'border-copper bg-copper-100/40' : 'border-ink-300/60',
            )}
          >
            <UploadCloud className="h-5 w-5 text-copper" />
            <span className="text-xs font-semibold">Drop a CSV here or browse</span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-ink-400">UTF-8 · header row · max 5 MB</span>
          </button>
        )}
        {error?.at === 'upload' && <ErrorNote message={error.message} />}
        {stale && (
          <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
            <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
            The design's placeholders changed since this CSV was uploaded. Upload it again so every token can be mapped.
          </p>
        )}
      </Section>

      {job && draft && (
        <Section title="2 · Map columns">
          <p className="text-[11px] leading-relaxed text-muted-foreground">Match each placeholder to a column in your file. We pre-filled the obvious ones.</p>
          <CsvMappingTable job={job} draft={draft} onChange={setDraft} />
          {unmapped.length > 0 && (
            <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
              <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
              {unmapped.map((u) => `{{${u}}}`).join(', ')} {unmapped.length > 1 ? 'are' : 'is'} not mapped and will print empty.
            </p>
          )}
          <Button className="w-full" variant={validated ? 'outline' : 'default'} onClick={validate} loading={validating}>
            {validated ? <RefreshCw /> : <CheckCircle2 />} {validated ? 'Re-validate rows' : 'Validate all rows'}
          </Button>
          {error?.at === 'map' && <ErrorNote message={error.message} />}
        </Section>
      )}

      {job && validated && (
        <Section title="3 · Check & preview">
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
          {error?.at === 'preview' && <ErrorNote message={error.message} />}
          {previews && (
            <div className="grid grid-cols-1 gap-2">
              {previews.length === 0 && <p className="text-[11px] text-muted-foreground">No valid rows to preview.</p>}
              {previews.map((p) => (
                <a key={p.rowIndex} href={p.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border bg-paper-50">
                  <img src={p.url} alt={`Server preview of row ${p.rowIndex}`} className="w-full object-contain" loading="lazy" />
                  <span className="block border-t px-2 py-1 font-mono text-[10px] text-ink-400">Row {p.rowIndex} · watermarked proof</span>
                </a>
              ))}
            </div>
          )}
        </Section>
      )}

      {job && validated && (
        <Section title="4 · Confirm for this order">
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

    </div>
  );
}
