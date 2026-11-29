/** Top bar: back, design name + save state, undo/redo, pre-flight badge, preview, export, save. */
import { ArrowLeft, Download, Eye, FileImage, FileText, LayoutTemplate, MoreHorizontal, Redo2, Save, Undo2, FileCode2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useDesigner } from '@/hooks/useDesignerStore';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import { IconButton } from './controls';

export type ExportFormat = 'pdf' | 'svg' | 'png';

export interface DesignerToolbarProps {
  productName: string;
  sizeLabel: string;
  onBack: () => void;
  onSave: () => void;
  saving: boolean;
  onPreview: () => void;
  onExport: (f: ExportFormat) => void;
  exporting: boolean;
  isAdmin: boolean;
  onSaveTemplate: () => void;
  errors: number;
  warnings: number;
  onShowIssues: () => void;
}

export function DesignerToolbar(p: DesignerToolbarProps) {
  const name = useDesigner((s) => s.name);
  const setName = useDesigner((s) => s.setName);
  const dirty = useDesigner((s) => s.dirty);
  const designId = useDesigner((s) => s.designId);
  const version = useDesigner((s) => s.version);
  const canUndo = useDesigner((s) => s.past.length > 0 || !!s.pending);
  const canRedo = useDesigner((s) => s.future.length > 0);
  const undo = useDesigner((s) => s.undo);
  const redo = useDesigner((s) => s.redo);
  const status = !designId ? 'Not saved yet' : dirty ? 'Unsaved changes' : `Saved${version ? ` · v${version}` : ''}`;

  return (
    <header className="flex h-14 shrink-0 items-center gap-1.5 border-b bg-ink px-2 text-paper sm:gap-2 sm:px-3">
      <button type="button" onClick={p.onBack} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-paper/80 hover:bg-white/10 hover:text-paper" aria-label="Back to product">
        <ArrowLeft className="h-4 w-4" />
      </button>
      <div className="hidden h-6 w-px bg-white/15 sm:block" />
      <div className="min-w-0 flex-1 sm:flex-none">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full min-w-0 rounded bg-transparent px-1 font-display text-sm font-semibold text-paper outline-none hover:bg-white/5 focus:bg-white/10 sm:w-56"
          aria-label="Design name"
          maxLength={120}
        />
        <p className="truncate px-1 font-mono text-[10px] uppercase tracking-wider text-paper/50">
          <span className={cn(dirty && 'text-copper-500')}>{status}</span>
          <span className="hidden sm:inline"> · {p.productName} · {p.sizeLabel}</span>
        </p>
      </div>
      <div className="flex items-center [&_button]:text-paper/80 [&_button:hover]:bg-white/10 [&_button:hover]:text-paper">
        <IconButton label="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo}>
          <Undo2 />
        </IconButton>
        <IconButton label="Redo (Ctrl+Y)" onClick={redo} disabled={!canRedo}>
          <Redo2 />
        </IconButton>
      </div>
      <div className="hidden flex-1 sm:block" />
      <button
        type="button"
        onClick={p.onShowIssues}
        className={cn(
          'hidden h-8 items-center gap-1.5 rounded-md px-2.5 font-mono text-[11px] md:inline-flex',
          p.errors ? 'bg-red-500/20 text-red-200' : p.warnings ? 'bg-amber-400/15 text-amber-200' : 'bg-forest-500/25 text-forest-100',
        )}
        title="Pre-flight checks"
      >
        {p.errors ? <ShieldAlert className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
        {p.errors ? `${p.errors} error${p.errors > 1 ? 's' : ''}` : p.warnings ? `${p.warnings} warning${p.warnings > 1 ? 's' : ''}` : 'Print-ready'}
      </button>
      <Button size="sm" variant="ghost" className="hidden text-paper hover:bg-white/10 lg:inline-flex" onClick={p.onPreview}>
        <Eye /> Proof preview
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="flex h-9 w-9 items-center justify-center rounded-md text-paper/80 hover:bg-white/10 hover:text-paper lg:w-auto lg:gap-1.5 lg:px-2.5 lg:text-xs lg:font-semibold" aria-label="More actions">
            <span className="hidden lg:inline-flex lg:items-center lg:gap-1.5">
              <Download className="h-4 w-4" /> Export
            </span>
            <MoreHorizontal className="h-4 w-4 lg:hidden" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem className="lg:hidden" onSelect={p.onPreview}>
            <Eye /> Proof preview
          </DropdownMenuItem>
          <DropdownMenuLabel>Export watermarked proof</DropdownMenuLabel>
          <DropdownMenuItem disabled={p.exporting} onSelect={() => p.onExport('pdf')}>
            <FileText /> PDF (vector)
          </DropdownMenuItem>
          <DropdownMenuItem disabled={p.exporting} onSelect={() => p.onExport('svg')}>
            <FileCode2 /> SVG
          </DropdownMenuItem>
          <DropdownMenuItem disabled={p.exporting} onSelect={() => p.onExport('png')}>
            <FileImage /> PNG
          </DropdownMenuItem>
          {p.isAdmin && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Admin</DropdownMenuLabel>
              <DropdownMenuItem onSelect={p.onSaveTemplate}>
                <LayoutTemplate /> Save as template…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button size="sm" onClick={p.onSave} loading={p.saving} className="shrink-0">
        <Save /> <span className="hidden sm:inline">Save</span>
      </Button>
    </header>
  );
}
