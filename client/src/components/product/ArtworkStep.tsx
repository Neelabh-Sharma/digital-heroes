import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, FileCheck2, FileText, Layers, LayoutTemplate, Lock, PenTool, ShoppingBag, Upload, X } from 'lucide-react';
import type { ArtworkFile, ProductDetail, TemplateSummary } from '@/types/api';
import { ArtworkUploader } from '@/components/upload/ArtworkUploader';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import { useAuth } from '@/store/auth';
import { cn } from '@/lib/utils';
import { designerLink, type ProductConfig } from './config';

type Path = 'design' | 'upload';

export interface ArtworkStepProps {
  detail: ProductDetail;
  config: ProductConfig;
  /** false while the configuration is invalid or the quote failed */
  canProceed: boolean;
  blockedReason?: string;
  onAddUploads: (files: ArtworkFile[]) => void;
  adding?: boolean;
}

const kb = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function ArtworkStep({ detail, config, canProceed, blockedReason, onAddUploads, adding }: ArtworkStepProps) {
  const { product, templates } = detail;
  const paths: Path[] = [...(product.supportsDesigner ? (['design'] as const) : []), ...(product.supportsUpload ? (['upload'] as const) : [])];
  const [path, setPath] = useState<Path>(paths[0] ?? 'design');
  const [templateId, setTemplateId] = useState<string | undefined>(templates[0]?._id);
  const [files, setFiles] = useState<ArtworkFile[]>([]);
  const [added, setAdded] = useState(false);
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();
  const location = useLocation();
  const next = encodeURIComponent(location.pathname + location.search);

  if (!paths.length) return <p className="text-sm text-muted-foreground">This product is configured by our studio team - contact us to order.</p>;

  return (
    <div>
      {paths.length > 1 && (
        <div role="tablist" aria-label="Artwork method" className="grid grid-cols-2 gap-2">
          {paths.map((p) => {
            const active = p === path;
            const Icon = p === 'design' ? PenTool : Upload;
            return (
              <button
                key={p}
                role="tab"
                id={`art-tab-${p}`}
                aria-selected={active}
                aria-controls={`art-panel-${p}`}
                type="button"
                onClick={() => setPath(p)}
                className={cn(
                  'flex items-start gap-3 rounded-xl border p-3.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'border-ink bg-ink text-paper shadow-lift' : 'border-ink/15 bg-card hover:border-ink/40',
                )}
              >
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', active ? 'bg-copper text-paper' : 'bg-paper-200 text-ink')}>
                  <Icon className="h-4 w-4" />
                </span>
                <span>
                  <span className="block font-display text-sm font-semibold leading-tight sm:text-base">{p === 'design' ? 'Design online' : 'Upload artwork'}</span>
                  <span className={cn('mt-0.5 block text-xs leading-snug', active ? 'text-paper/65' : 'text-ink-400')}>
                    {p === 'design' ? 'Templates, fonts, live print guides' : 'Print-ready PDF, AI, SVG, PNG, JPG'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {path === 'design' && product.supportsDesigner && (
        <div role="tabpanel" id="art-panel-design" aria-labelledby="art-tab-design" className="mt-5 space-y-4">
          {product.supportsVariableData && (
            <div className="flex gap-3 rounded-lg border border-forest/25 bg-forest-100/60 p-3 text-sm text-forest">
              <Layers className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                <strong>Variable data:</strong> personalise every piece from a CSV (names, numbers, roles). You&apos;ll map columns to the template&apos;s placeholders and
                preview rows inside the designer - each row becomes its own print-ready page.
              </p>
            </div>
          )}
          <fieldset>
            <legend className="mb-2 flex items-center gap-2 text-sm font-medium text-ink-700">
              <LayoutTemplate className="h-4 w-4 text-ink-400" /> Start from
            </legend>
            <div role="radiogroup" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <TemplateOption active={!templateId} onClick={() => setTemplateId(undefined)} title="Blank canvas" sub={`${config.widthMm || '–'}×${config.heightMm || '–'} mm`} />
              {templates.map((t) => (
                <TemplateOption key={t._id} active={templateId === t._id} onClick={() => setTemplateId(t._id)} template={t} title={t.name} sub={`${t.widthMm}×${t.heightMm} mm`} />
              ))}
            </div>
          </fieldset>
          <Button size="lg" className="w-full" disabled={!canProceed} onClick={() => navigate(designerLink(product.slug, config, templateId))}>
            {user ? 'Open the designer' : 'Sign in & open the designer'} <ArrowRight />
          </Button>
          <p className={cn('text-center text-xs', !canProceed && blockedReason ? 'font-medium text-amber-800' : 'text-muted-foreground')}>
            {!canProceed && blockedReason ? blockedReason : user ? 'Your size, material and quantity carry over. Add to cart from the designer.' : "You'll be asked to sign in first so your design is saved to your account."}
          </p>
        </div>
      )}

      {path === 'upload' && product.supportsUpload && (
        <div role="tabpanel" id="art-panel-upload" aria-labelledby="art-tab-upload" className="mt-5 space-y-4">
          {product.supportsVariableData && (
            <p className="flex gap-2 text-xs text-ink-600">
              <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest" />
              Uploaded artwork prints identically on every piece. For per-piece names or numbers, use <button className="font-semibold underline" onClick={() => setPath('design')}>Design online</button> with a CSV.
            </p>
          )}
          {!user ? (
            <div className="grid-paper flex flex-col items-center gap-3 rounded-xl border border-dashed border-ink/25 px-5 py-8 text-center">
              <Lock className="h-5 w-5 text-ink-400" />
              <p className="max-w-xs text-sm text-ink-600">Sign in to upload artwork - files are stored privately against your account and checked before proofing.</p>
              <Button asChild variant="dark">
                <Link to={`/login?next=${next}`}>Sign in to upload</Link>
              </Button>
            </div>
          ) : (
            <>
              <ArtworkUploader
                purpose="print-ready"
                onUploaded={(f) => {
                  setAdded(false);
                  setFiles((cur) => (cur.some((c) => c._id === f._id) ? cur : [...cur, f]));
                }}
              />
              <ul className="text-xs text-ink-600 space-y-1" aria-label="Artwork requirements">
                <li className="flex gap-2">
                  <FileCheck2 className="h-3.5 w-3.5 text-forest" /> Supply {config.widthMm}×{config.heightMm} mm plus {product.print.bleedMm} mm bleed, {product.print.dpi} dpi for raster images.
                </li>
                <li className="flex gap-2">
                  <FileCheck2 className="h-3.5 w-3.5 text-forest" /> Keep text {product.print.safeMm} mm inside the trim. Outline fonts in PDF/AI.
                </li>
              </ul>
              {files.length > 0 && (
                <ul className="space-y-2" aria-label="Uploaded files">
                  {files.map((f) => (
                    <li key={f._id} className="flex items-start gap-3 rounded-lg border border-ink/10 bg-card p-3">
                      {f.previewUrl ? <img src={f.previewUrl} alt="" className="h-12 w-12 rounded border object-contain bg-paper-50" /> : <FileText className="h-12 w-12 rounded border p-3 text-ink-400" />}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-ink">{f.originalName}</div>
                        <div className="font-mono text-[10.5px] uppercase text-ink-400">
                          {f.kind} · {kb(f.sizeBytes)}
                          {f.meta.pageCount ? ` · ${f.meta.pageCount} page${f.meta.pageCount > 1 ? 's' : ''}` : ''}
                          {f.meta.dpi ? ` · ${f.meta.dpi} dpi` : ''}
                        </div>
                        {f.warnings.map((w) => (
                          <p key={w} className="mt-1 flex items-start gap-1 text-[11px] text-amber-700">
                            <AlertTriangle className="mt-px h-3 w-3 shrink-0" /> {w}
                          </p>
                        ))}
                        {f.preview.note && <p className="mt-1 text-[11px] text-ink-400">{f.preview.note}</p>}
                      </div>
                      <button type="button" onClick={() => setFiles((cur) => cur.filter((c) => c._id !== f._id))} className="rounded p-1 text-ink-400 hover:bg-muted hover:text-ink" aria-label={`Remove ${f.originalName}`}>
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Button
                size="lg"
                className="w-full"
                disabled={!canProceed || files.length === 0}
                loading={adding}
                onClick={() => {
                  onAddUploads(files);
                  setFiles([]);
                  setAdded(true);
                }}
              >
                <ShoppingBag /> Add to cart
              </Button>
              {added && files.length === 0 ? (
                <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-forest/25 bg-forest-100/60 px-3 py-2.5 text-sm text-forest animate-in fade-in-0 slide-in-from-bottom-1 duration-200">
                  <span className="flex items-center gap-2 font-medium">
                    <CheckCircle2 className="h-4 w-4" aria-hidden /> Added to your cart
                  </span>
                  <Link to="/cart" className="font-semibold underline-offset-4 hover:underline">
                    Review cart &amp; check out →
                  </Link>
                </div>
              ) : (
                <p className={cn('text-center text-xs', !canProceed && blockedReason ? 'font-medium text-amber-800' : 'text-muted-foreground')}>
                  {!canProceed && blockedReason ? blockedReason : files.length === 0 ? 'Upload at least one file to continue.' : 'We check every file and send a proof before anything is printed.'}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function TemplateOption({ active, onClick, title, sub, template }: { active: boolean; onClick: () => void; title: string; sub: string; template?: TemplateSummary }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn('group overflow-hidden rounded-lg border text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', active ? 'border-copper ring-1 ring-copper' : 'border-ink/15 hover:border-ink/40')}
    >
      <div className="grid-paper flex aspect-[4/3] items-center justify-center bg-paper-50">
        {template?.thumbnail ? (
          <img src={template.thumbnail} alt="" className="h-full w-full object-contain p-2" />
        ) : (
          <span className={cn('flex h-1/2 w-2/3 items-center justify-center rounded border border-dashed font-mono text-[10px] uppercase', template ? 'border-ink/30 bg-card text-ink-600' : 'border-ink/25 text-ink-400')}>
            {template ? 'Template' : 'Blank'}
          </span>
        )}
      </div>
      <div className="bg-card px-2.5 py-2">
        <div className="truncate text-[13px] font-semibold text-ink">{title}</div>
        <div className="flex items-center justify-between gap-1">
          <span className="font-mono text-[10px] text-ink-400">{sub}</span>
          {template && template.placeholders.length > 0 && (
            <Badge variant="forest" className="px-1.5 py-0 text-[9px]">
              {template.placeholders.length} fields
            </Badge>
          )}
        </div>
      </div>
    </button>
  );
}
