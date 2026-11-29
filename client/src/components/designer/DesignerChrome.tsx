/**
 * Small pieces of designer chrome: a Radix popover shell, the autosave status pill, the
 * pre-flight popover (issues, click to select) and the keyboard shortcuts help.
 */
import { useEffect, useState, type ReactNode } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { AlertTriangle, Check, CircleAlert, CloudOff, Keyboard, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useDesigner } from '@/hooks/useDesignerStore';
import type { SaveStatus } from '@/hooks/useDesignerSession';
import type { DesignIssue } from '@/utils/designValidation';
import { cn } from '@/lib/utils';
import { IssueList } from './IssueList';

/* ---------------- popover shell ---------------- */

export function DesignerPopover({
  trigger,
  children,
  open,
  onOpenChange,
  align = 'end',
  side = 'bottom',
  className,
}: {
  trigger: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (o: boolean) => void;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
}) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align={align}
          side={side}
          sideOffset={8}
          collisionPadding={12}
          // Esc closes the popover only - it must not also deselect the element on the canvas
          onEscapeKeyDown={(e) => e.stopPropagation()}
          className={cn('z-50 w-[min(340px,calc(100vw-24px))] rounded-xl border bg-popover p-3 text-popover-foreground shadow-lift outline-none animate-in fade-in-0 zoom-in-95', className)}
        >
          {children}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/* ---------------- autosave status ---------------- */

const timeFmt = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

function useNow(active: boolean, ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [active, ms]);
  return now;
}

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** "Saving..." / "Saved 10:42" / "Offline - retrying in 8s" / "Fix 2 issues to save" (with icon, not colour alone). */
export function SaveStatusPill({ status, errorCount, className }: { status: SaveStatus; errorCount: number; className?: string }) {
  const dirty = useDesigner((s) => s.dirty);
  const designId = useDesigner((s) => s.designId);
  const version = useDesigner((s) => s.version);
  const online = useOnline();
  const retrying = status.kind === 'offline' || (status.kind === 'error' && !!status.retryAt);
  const now = useNow(retrying);

  let icon: ReactNode;
  let text: string;
  let tone = 'text-paper/55';
  let title: string | undefined;
  if (status.kind === 'saving') {
    icon = <Loader2 className="h-3 w-3 animate-spin" />;
    text = 'Saving…';
  } else if (!online || status.kind === 'offline') {
    const secs = status.kind === 'offline' ? Math.max(0, Math.ceil((status.retryAt - now) / 1000)) : 0;
    icon = <CloudOff className="h-3 w-3" />;
    text = online && secs > 0 ? `Offline · retry in ${secs}s` : 'Offline · retrying';
    tone = 'text-amber-200';
    title = 'Your changes are kept on this device and saved as soon as the connection is back.';
  } else if (status.kind === 'error') {
    icon = <CircleAlert className="h-3 w-3" />;
    text = status.retryAt ? "Couldn't save · retrying" : 'Not saved · see pre-flight';
    tone = 'text-red-200';
    title = status.message;
  } else if (dirty && errorCount > 0) {
    icon = <AlertTriangle className="h-3 w-3" />;
    text = `Fix ${errorCount} issue${errorCount > 1 ? 's' : ''} to save`;
    tone = 'text-amber-200';
    title = 'Autosave resumes once every element is inside the print area.';
  } else if (dirty) {
    icon = <span className="h-1.5 w-1.5 rounded-full bg-copper-500" />;
    text = designId ? 'Unsaved changes' : 'Draft · saves automatically';
    tone = 'text-copper-500';
  } else if (designId) {
    icon = <Check className="h-3 w-3" />;
    text = status.kind === 'saved' ? `Saved ${timeFmt(status.at)}` : 'Saved';
    title = version ? `Version ${version}` : undefined;
  } else {
    icon = <span className="h-1.5 w-1.5 rounded-full bg-paper/40" />;
    text = 'Not saved yet';
  }
  return (
    <span className={cn('inline-flex items-center gap-1', tone, className)} title={title} aria-live="polite">
      {icon}
      {text}
    </span>
  );
}

/* ---------------- pre-flight ---------------- */

export function PreflightPopover({
  issues,
  errors,
  warnings,
  onFixAll,
  variant = 'toolbar',
  className,
}: {
  issues: DesignIssue[];
  errors: number;
  warnings: number;
  onFixAll?: () => void;
  variant?: 'toolbar' | 'floating';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const select = useDesigner((s) => s.select);
  const label = errors ? `${errors} error${errors > 1 ? 's' : ''}` : warnings ? `${warnings} warning${warnings > 1 ? 's' : ''}` : 'Print-ready';
  const Icon = errors || warnings ? ShieldAlert : ShieldCheck;
  const trigger =
    variant === 'toolbar' ? (
      <button
        type="button"
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 font-mono text-[11px] transition-colors',
          errors ? 'bg-red-500/20 text-red-200 hover:bg-red-500/30' : warnings ? 'bg-amber-400/15 text-amber-200 hover:bg-amber-400/25' : 'bg-forest-500/25 text-forest-100 hover:bg-forest-500/35',
          className,
        )}
        aria-label={`Pre-flight checks: ${label}`}
      >
        <Icon className="h-3.5 w-3.5" />
        {label}
      </button>
    ) : (
      <button
        type="button"
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 font-mono text-[10px] font-semibold uppercase tracking-wider shadow-card backdrop-blur',
          errors ? 'border-red-200 bg-red-50/95 text-red-800' : warnings ? 'border-amber-200 bg-amber-50/95 text-amber-800' : 'border-forest/30 bg-card/95 text-forest',
          className,
        )}
        aria-label={`Pre-flight checks: ${label}`}
      >
        <Icon className="h-3.5 w-3.5" />
        {label}
      </button>
    );
  return (
    <DesignerPopover open={open} onOpenChange={setOpen} trigger={trigger} align={variant === 'toolbar' ? 'end' : 'start'}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="eyebrow">Pre-flight</p>
        <p className="font-mono text-[10px] text-ink-400">{issues.length ? 'Click an issue to select it' : ''}</p>
      </div>
      <div className="max-h-[50vh] overflow-y-auto">
        <IssueList
          issues={issues}
          onPick={(id) => {
            select(id);
            setOpen(false);
          }}
          onFix={
            onFixAll &&
            (() => {
              onFixAll();
              setOpen(false);
            })
          }
        />
      </div>
      <p className="mt-2 border-t pt-2 text-[10px] leading-relaxed text-muted-foreground">Errors block saving and ordering. Warnings are worth a look but will still print.</p>
    </DesignerPopover>
  );
}

/* ---------------- shortcuts ---------------- */

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl';

const SHORTCUTS: { group: string; items: [string[], string][] }[] = [
  {
    group: 'Edit',
    items: [
      [[MOD, 'Z'], 'Undo'],
      [[MOD, 'Y'], 'Redo'],
      [[MOD, 'D'], 'Duplicate'],
      [['Del'], 'Delete selection'],
      [[MOD, 'S'], 'Save now'],
      [['Esc'], 'Deselect'],
    ],
  },
  {
    group: 'Move',
    items: [
      [['←', '↑', '→', '↓'], 'Nudge 0.5 mm'],
      [['Shift', 'Arrow'], 'Nudge 5 mm'],
      [['Alt', 'drag'], 'Move without snapping'],
      [['Double-click'], 'Edit text'],
    ],
  },
  {
    group: 'View',
    items: [
      [[MOD, '+'], 'Zoom in'],
      [[MOD, '−'], 'Zoom out'],
      [[MOD, '0'], 'Fit to screen'],
      [[MOD, '1'], 'Actual size (100%)'],
      [[MOD, 'scroll'], 'Zoom at cursor'],
      [['Drag background'], 'Pan'],
      [['?'], 'Show this help'],
    ],
  },
];

export function ShortcutsPopover({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <DesignerPopover
      open={open}
      onOpenChange={setOpen}
      className="w-[min(540px,calc(100vw-24px))]"
      trigger={
        <button type="button" aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)" className={cn('flex h-9 w-9 items-center justify-center rounded-md text-paper/80 hover:bg-white/10 hover:text-paper', className)}>
          <Keyboard className="h-4 w-4" />
        </button>
      }
    >
      <p className="eyebrow mb-2">Keyboard shortcuts</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {SHORTCUTS.map((g) => (
          <div key={g.group} className={cn(g.group === 'View' && 'sm:col-span-2')}>
            <p className="mb-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-400">{g.group}</p>
            <dl className={cn('space-y-1', g.group === 'View' && 'sm:grid sm:grid-cols-2 sm:gap-x-4 sm:space-y-0 sm:gap-y-1')}>
              {g.items.map(([keys, what]) => (
                <div key={what} className="flex items-center justify-between gap-2 text-xs">
                  <dt className="text-ink-600">{what}</dt>
                  <dd className="flex shrink-0 gap-0.5">
                    {keys.map((k) => (
                      <kbd key={k} className="min-w-[20px] rounded border border-b-2 bg-paper-50 px-1 text-center font-mono text-[10px] leading-4 text-ink">
                        {k}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </DesignerPopover>
  );
}
