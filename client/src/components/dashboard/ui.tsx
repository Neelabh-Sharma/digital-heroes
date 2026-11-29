/** Small presentational building blocks shared by the dashboard and admin console. */
import { forwardRef, useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label, Textarea } from '@/components/ui/input';
import { cn, pageHidden } from '@/lib/utils';
import type { PageMeta } from '@/types/api';

/** KPI tile with a mono spec label. */
export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'default',
  to,
  loading,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: 'default' | 'copper' | 'forest' | 'ink';
  to?: string;
  loading?: boolean;
}) {
  const body = (
    <Card
      className={cn(
        'group relative h-full overflow-hidden p-4 transition-shadow sm:p-5',
        to && 'hover:shadow-lift',
        tone === 'ink' && 'border-ink bg-ink text-paper',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className={cn('eyebrow', tone === 'ink' && 'text-ink-300')}>{label}</span>
        {icon && (
          <span
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&_svg]:h-4 [&_svg]:w-4',
              tone === 'copper' ? 'bg-copper-100 text-copper-700' : tone === 'forest' ? 'bg-forest-100 text-forest' : tone === 'ink' ? 'bg-ink-700 text-paper' : 'bg-muted text-ink-600',
            )}
          >
            {icon}
          </span>
        )}
      </div>
      {loading ? <Skeleton className="mt-3 h-8 w-24" /> : <div className="mt-2 font-display text-2xl font-bold tabular-nums sm:text-[28px]">{value}</div>}
      {hint && <div className={cn('mt-1 text-xs', tone === 'ink' ? 'text-ink-300' : 'text-muted-foreground')}>{hint}</div>}
      {to && <ArrowUpRight className="absolute bottom-3 right-3 h-4 w-4 text-ink-300 opacity-0 transition-opacity group-hover:opacity-100" />}
    </Card>
  );
  return to ? (
    <Link to={to} className="block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {body}
    </Link>
  ) : (
    body
  );
}

/** Card with a compact header row (title + optional action). */
export function Panel({ title, eyebrow, action, children, className, bodyClassName }: { title?: ReactNode; eyebrow?: string; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <Card className={cn('min-w-0', className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {eyebrow && <div className="eyebrow mb-0.5">{eyebrow}</div>}
            {title && <h2 className="truncate font-display text-base font-semibold">{title}</h2>}
          </div>
          {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={cn('p-4 sm:p-5', bodyClassName)}>{children}</div>
    </Card>
  );
}

/** Label/value pair in the technical spec style. */
export function Spec({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-400">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-ink">{children}</dd>
    </div>
  );
}

export function Pagination({ meta, onPage, className }: { meta?: PageMeta; onPage: (page: number) => void; className?: string }) {
  if (!meta || meta.pages <= 1) return null;
  return (
    <div className={cn('flex items-center justify-between gap-3 pt-4 text-sm', className)}>
      <span className="font-mono text-xs text-muted-foreground">
        Page {meta.page} / {meta.pages} · {meta.total} total
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="Previous page">
          <ChevronLeft /> Prev
        </Button>
        <Button variant="outline" size="sm" disabled={meta.page >= meta.pages} onClick={() => onPage(meta.page + 1)} aria-label="Next page">
          Next <ChevronRight />
        </Button>
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2 p-4" aria-busy="true">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-3">
          {Array.from({ length: cols }).map((__, c) => (
            <Skeleton key={c} className={cn('h-8', c === 0 ? 'w-28 shrink-0' : 'flex-1')} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function CardGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('grid gap-4 sm:grid-cols-2 lg:grid-cols-3', className)} aria-busy="true">
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className="h-56 rounded-xl" />
      ))}
    </div>
  );
}

/**
 * Confirmation dialog for destructive or irreversible actions.
 * Optional `requireReason` renders a textarea whose value is passed to onConfirm.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  destructive,
  loading,
  requireReason,
  reasonLabel = 'Reason',
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  onConfirm: (reason: string) => void;
  children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setReason('');
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription asChild><div>{description}</div></DialogDescription>}
        </DialogHeader>
        {children}
        {requireReason && (
          <div className="space-y-1.5">
            <Label htmlFor="confirm-reason">{reasonLabel}</Label>
            <Textarea id="confirm-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            Cancel
          </Button>
          <Button variant={destructive ? 'destructive' : 'default'} loading={loading} disabled={requireReason && reason.trim().length < 3} onClick={() => onConfirm(reason.trim())}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Subtle entrance animation for page sections. */
export function FadeIn({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div initial={pageHidden() ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay }} className={className}>
      {children}
    </motion.div>
  );
}

/** Compact segmented filter (chips) - scrolls horizontally on small screens instead of overflowing the page. */
export function ChipFilter<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; className?: string }) {
  return (
    <div className={cn('-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 pb-1', className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors',
            value === o.value ? 'border-ink bg-ink text-paper' : 'border-border bg-card text-ink-600 hover:border-ink-300',
          )}
        >
          {o.label}
          {o.count != null && <span className={cn('rounded-full px-1.5 text-[10px]', value === o.value ? 'bg-ink-600' : 'bg-muted')}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Native select styled like the kit's inputs - used in dense filter bars where Radix Select is heavy. */
export const NativeSelect = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function NativeSelect({ className, children, ...props }, ref) {
  return (
    <select
      ref={ref}
      className={cn('h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
      {...props}
    >
      {children}
    </select>
  );
});
