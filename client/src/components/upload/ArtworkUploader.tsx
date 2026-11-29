/**
 * Drag-and-drop uploader for PNG / JPG / SVG / PDF / AI -> POST /uploads (multipart `file` + `purpose`).
 * Shows real upload progress, the server's honest preview (raster/SVG preview PNG, or the server's
 * note for PDF/AI which are never faked as images) and the server's warnings (e.g. low DPI).
 */
import { useCallback, useId, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { AlertTriangle, CheckCircle2, FileText, ImageOff, RefreshCw, UploadCloud, X } from 'lucide-react';
import { upload, errorMessage } from '@/services/api';
import type { ArtworkFile } from '@/types/api';
import { Progress } from '@/components/ui/misc';
import { Badge } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface ArtworkUploaderProps {
  purpose?: 'print-ready' | 'design-asset';
  /** accepted file types; default PNG, JPG, SVG, PDF, AI */
  accept?: string;
  onUploaded: (file: ArtworkFile) => void;
  className?: string;
  compact?: boolean;
}

export const MAX_ARTWORK_BYTES = 25 * 1024 * 1024;
const DEFAULT_ACCEPT = '.png,.jpg,.jpeg,.svg,.pdf,.ai,image/png,image/jpeg,image/svg+xml,application/pdf,application/postscript,application/illustrator';
const KNOWN_EXT = ['png', 'jpg', 'jpeg', 'svg', 'pdf', 'ai'];

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

const extOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

/** Client-side pre-check (the server re-validates by magic bytes). */
function precheck(file: File, accept: string): string | null {
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_ARTWORK_BYTES) return `${file.name} is ${formatBytes(file.size)} - the limit is 25 MB.`;
  const ext = extOf(file.name);
  const tokens = accept
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  const extAllowed = tokens.filter((t) => t.startsWith('.')).map((t) => t.slice(1));
  const allowed = extAllowed.length ? extAllowed : KNOWN_EXT;
  if (!allowed.includes(ext)) return `.${ext || '?'} files are not supported. Use ${allowed.map((a) => a.toUpperCase()).join(', ')}.`;
  return null;
}

type State = { phase: 'idle' } | { phase: 'uploading'; name: string; size: number; pct: number } | { phase: 'error'; message: string } | { phase: 'done'; file: ArtworkFile };

export function ArtworkUploader({ purpose = 'print-ready', accept = DEFAULT_ACCEPT, onUploaded, className, compact }: ArtworkUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State>({ phase: 'idle' });
  const [over, setOver] = useState(false);
  const inputId = useId();

  const start = useCallback(
    async (file: File) => {
      const problem = precheck(file, accept);
      if (problem) {
        setState({ phase: 'error', message: problem });
        return;
      }
      setState({ phase: 'uploading', name: file.name, size: file.size, pct: 0 });
      const form = new FormData();
      form.append('purpose', purpose);
      form.append('file', file);
      try {
        const result = await upload<ArtworkFile>('/uploads', form, (pct) => setState((s) => (s.phase === 'uploading' ? { ...s, pct } : s)));
        onUploaded(result);
        // compact mode (designer sidebar) returns to the drop zone; full mode shows the result card
        setState(compact ? { phase: 'idle' } : { phase: 'done', file: result });
      } catch (err) {
        setState({ phase: 'error', message: errorMessage(err, 'Upload failed') });
      }
    },
    [accept, purpose, onUploaded, compact],
  );

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void start(f);
  };
  const open = () => inputRef.current?.click();
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  };

  const busy = state.phase === 'uploading';

  return (
    <div className={cn('space-y-3', className)}>
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void start(f);
        }}
      />
      {state.phase === 'done' && !compact ? (
        <UploadedFileCard file={state.file} onReplace={open} />
      ) : (
        <div
          role="button"
          tabIndex={0}
          aria-label="Upload artwork file"
          aria-busy={busy}
          onClick={() => !busy && open()}
          onKeyDown={onKey}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={cn(
            'group relative flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed bg-paper-50 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            compact ? 'gap-1.5 px-3 py-4' : 'gap-3 px-6 py-10',
            over ? 'border-copper bg-copper-100/50' : 'border-ink-300/60 hover:border-copper hover:bg-copper-100/30',
            busy && 'pointer-events-none',
          )}
        >
          {busy ? (
            <div className="w-full max-w-xs space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-ink">{state.name}</span>
                <span className="font-mono tabular-nums text-ink-400">{state.pct}%</span>
              </div>
              <Progress value={state.pct} />
              <p className="font-mono text-[10px] uppercase tracking-wider text-ink-400">{state.pct >= 100 ? 'Checking file on server…' : `Uploading · ${formatBytes(state.size)}`}</p>
            </div>
          ) : (
            <>
              <span className={cn('flex items-center justify-center rounded-full bg-card text-copper shadow-sm ring-1 ring-border', compact ? 'h-8 w-8' : 'h-12 w-12')}>
                <UploadCloud className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
              </span>
              <div>
                <p className={cn('font-semibold text-ink', compact ? 'text-xs' : 'text-sm')}>
                  {over ? 'Drop to upload' : compact ? 'Upload image or logo' : 'Drag & drop artwork, or click to browse'}
                </p>
                <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-400">PNG · JPG · SVG · PDF · AI — max 25 MB</p>
              </div>
            </>
          )}
        </div>
      )}
      {state.phase === 'error' && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="flex-1">{state.message}</span>
          <button type="button" onClick={() => setState({ phase: 'idle' })} className="shrink-0 opacity-70 hover:opacity-100" aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

/** Result card for an uploaded artwork file: honest preview, page/pixel info, size and warnings. */
export function UploadedFileCard({ file, onRemove, onReplace, className, dense }: { file: ArtworkFile; onRemove?: () => void; onReplace?: () => void; className?: string; dense?: boolean }) {
  const [imgFailed, setImgFailed] = useState(false);
  const vector = file.kind === 'pdf' || file.kind === 'ai';
  const showImage = file.preview.supported && file.previewUrl && !imgFailed;
  const dims =
    file.meta.pageCount != null
      ? `${file.meta.pageCount} page${file.meta.pageCount === 1 ? '' : 's'}${file.meta.pageWidthMm && file.meta.pageHeightMm ? ` · ${Math.round(file.meta.pageWidthMm)}×${Math.round(file.meta.pageHeightMm)} mm` : ''}`
      : file.meta.widthPx && file.meta.heightPx
        ? `${file.meta.widthPx}×${file.meta.heightPx} px${file.meta.dpi ? ` · ${Math.round(file.meta.dpi)} DPI` : ''}`
        : null;

  return (
    <div className={cn('overflow-hidden rounded-xl border bg-card', className)}>
      <div className={cn('flex gap-3', dense ? 'p-2.5' : 'p-3')}>
        <div className={cn('relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-[conic-gradient(#efe9df_25%,#fbf9f5_0_50%,#efe9df_0_75%,#fbf9f5_0)] bg-[length:12px_12px]', dense ? 'h-14 w-14' : 'h-20 w-20')}>
          {showImage ? (
            <img src={file.previewUrl} alt={`Preview of ${file.originalName}`} className="h-full w-full object-contain" onError={() => setImgFailed(true)} />
          ) : (
            <div className="flex flex-col items-center gap-0.5 px-1 text-center text-ink-400">
              {vector ? <FileText className="h-5 w-5" /> : <ImageOff className="h-5 w-5" />}
              <span className="font-mono text-[9px] font-semibold uppercase">{file.kind}</span>
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 truncate text-sm font-semibold text-ink" title={file.originalName}>
              {file.originalName}
            </p>
            {onRemove && (
              <button type="button" onClick={onRemove} className="shrink-0 rounded p-0.5 text-ink-400 hover:bg-muted hover:text-ink" aria-label={`Remove ${file.originalName}`}>
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-ink-400">
            <span className="uppercase">{file.kind}</span>
            <span>·</span>
            <span>{formatBytes(file.sizeBytes)}</span>
            {dims && (
              <>
                <span>·</span>
                <span>{dims}</span>
              </>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {file.warnings.length === 0 ? (
              <Badge variant="forest" className="normal-case tracking-normal">
                <CheckCircle2 className="h-3 w-3" /> Checked
              </Badge>
            ) : (
              <Badge variant="warning" className="normal-case tracking-normal">
                <AlertTriangle className="h-3 w-3" /> {file.warnings.length} warning{file.warnings.length > 1 ? 's' : ''}
              </Badge>
            )}
            {onReplace && (
              <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={onReplace}>
                <RefreshCw /> Replace
              </Button>
            )}
          </div>
        </div>
      </div>
      {(!showImage && file.preview.note) || file.warnings.length > 0 ? (
        <div className="space-y-1 border-t bg-paper-50 px-3 py-2 text-xs">
          {!showImage && file.preview.note && <p className="text-ink-600">{file.preview.note}</p>}
          {!showImage && !file.preview.note && vector && <p className="text-ink-600">No raster preview is generated for {file.kind.toUpperCase()} files; the original vector file is used for print.</p>}
          {file.warnings.map((w) => (
            <p key={w} className="flex items-start gap-1.5 text-amber-800">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default ArtworkUploader;
