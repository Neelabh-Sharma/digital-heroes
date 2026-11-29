/** Bottom sheet for designer panels on small screens (keeps the canvas visible above it). */
import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * `className` positions the sheet (e.g. above the designer's bottom action bar so it keeps
 * working as a tab switcher while a sheet is open).
 */
export function MobileSheet({ open, title, onClose, children, tall, footer, className }: { open: boolean; title: string; onClose: () => void; children: ReactNode; tall?: boolean; footer?: ReactNode; className?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <div className={cn('fixed inset-x-0 bottom-0 z-40 overflow-hidden lg:hidden', !open && 'pointer-events-none', className)} aria-hidden={!open}>
      <div
        role="dialog"
        aria-label={title}
        className={cn(
          'flex flex-col rounded-t-2xl border-t bg-card shadow-[0_-12px_40px_-12px_rgba(20,26,38,0.35)] transition-transform duration-200 ease-out',
          tall ? 'max-h-[72dvh]' : 'max-h-[52dvh]',
          open ? 'translate-y-0' : 'translate-y-full',
        )}
      >
        <div className="relative flex shrink-0 items-center justify-between border-b px-4 pb-2 pt-3">
          <span className="absolute left-1/2 top-1.5 h-1 w-10 -translate-x-1/2 rounded-full bg-ink-300/60" />
          <h2 className="font-display text-sm font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="-mr-1 flex h-9 w-9 items-center justify-center rounded-md hover:bg-muted" aria-label="Close panel">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain', !footer && 'pb-[env(safe-area-inset-bottom)]')}>{open && children}</div>
        {open && footer && <div className="shrink-0 pb-[env(safe-area-inset-bottom)]">{footer}</div>}
      </div>
    </div>
  );
}
