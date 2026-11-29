/**
 * Top bar: back, design name + autosave state, undo/redo, panel toggles, pre-flight popover,
 * shortcuts help, preview, export, save.
 */
import { ArrowLeft, Download, Eye, FileImage, FileText, LayoutTemplate, MoreHorizontal, PanelLeft, PanelRight, Redo2, Save, Undo2, FileCode2 } from 'lucide-react';
import { useDesigner } from '@/hooks/useDesignerStore';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import type { SaveStatus } from '@/hooks/useDesignerSession';
import type { DesignIssue } from '@/utils/designValidation';
import { IconButton } from './controls';
import { PreflightPopover, SaveStatusPill, ShortcutsPopover } from './DesignerChrome';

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
  saveStatus: SaveStatus;
  issues: DesignIssue[];
  errors: number;
  warnings: number;
  onFixAll?: () => void;
  leftOpen: boolean;
  rightOpen: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
}

export function DesignerToolbar(p: DesignerToolbarProps) {
  const name = useDesigner((s) => s.name);
  const setName = useDesigner((s) => s.setName);
  const canUndo = useDesigner((s) => s.past.length > 0 || !!s.pending);
  const canRedo = useDesigner((s) => s.future.length > 0);
  const undo = useDesigner((s) => s.undo);
  const redo = useDesigner((s) => s.redo);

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
          <SaveStatusPill status={p.saveStatus} errorCount={p.errors} />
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
        <span className="mx-1 hidden h-5 w-px bg-white/15 lg:block" />
        <IconButton label={p.leftOpen ? 'Hide left panel' : 'Show left panel'} onClick={p.onToggleLeft} className={cn('hidden lg:inline-flex', !p.leftOpen && 'bg-white/10')}>
          <PanelLeft />
        </IconButton>
        <IconButton label={p.rightOpen ? 'Hide right panel' : 'Show right panel'} onClick={p.onToggleRight} className={cn('hidden lg:inline-flex', !p.rightOpen && 'bg-white/10')}>
          <PanelRight />
        </IconButton>
      </div>
      <div className="hidden flex-1 sm:block" />
      <PreflightPopover issues={p.issues} errors={p.errors} warnings={p.warnings} onFixAll={p.onFixAll} className="hidden md:inline-flex" />
      <ShortcutsPopover className="hidden md:flex" />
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
