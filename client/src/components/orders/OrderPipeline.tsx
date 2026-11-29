/**
 * Visual QUOTE -> ORDER -> ARTWORK -> PROOF -> PRODUCTION -> COMPLETED stepper for customer screens.
 * - `full`: numbered steps with icons, dates reached (from statusHistory) and a "what happens next" line.
 * - `compact`: thin segmented bar plus the current stage in words (list cards).
 * Colour is never the only signal: done steps carry a check, the current step is labelled "Now".
 */
import type { ReactNode } from 'react';
import { Check, CreditCard, FileCheck2, Factory, FileText, PackageCheck, Palette } from 'lucide-react';
import { cn, formatDate } from '@/lib/utils';
import { PIPELINE, type OrderStatus, type StatusHistoryEntry } from '@/types/api';
import { STATUS_LABEL } from '@/components/dashboard/lib';

const STEP_ICON: Record<string, ReactNode> = {
  QUOTE: <FileText />,
  ORDER: <CreditCard />,
  ARTWORK: <Palette />,
  PROOF: <FileCheck2 />,
  PRODUCTION: <Factory />,
  COMPLETED: <PackageCheck />,
};

/** Short labels so six steps fit a 360px screen without truncation. */
const SHORT_LABEL: Record<string, string> = { QUOTE: 'Quote', ORDER: 'Order', ARTWORK: 'Artwork', PROOF: 'Proof', PRODUCTION: 'Print', COMPLETED: 'Done' };

/** Plain-language description of what the current stage means for the customer. */
export const STAGE_HINT: Record<OrderStatus, string> = {
  QUOTE: 'Saved as a quote - pay to place the order.',
  ORDER: 'Payment received - we are preparing your artwork.',
  ARTWORK: 'Our studio is checking your artwork for print.',
  PROOF: 'Proofing - each approved proof unlocks production.',
  PRODUCTION: 'Approved and printing now.',
  COMPLETED: 'Printed and dispatched.',
  CANCELLED: 'This order was cancelled.',
};

function reachedAt(history: StatusHistoryEntry[] | undefined, s: OrderStatus) {
  const hits = (history ?? []).filter((h) => h.to === s);
  if (!hits.length) return undefined;
  return hits.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())[0].at;
}

export function OrderPipeline({
  status,
  history,
  variant = 'full',
  attention,
  hint = true,
  note,
  className,
}: {
  status: OrderStatus;
  history?: StatusHistoryEntry[];
  variant?: 'full' | 'compact';
  /** highlight the current step as waiting on the customer (e.g. proof awaiting approval) */
  attention?: boolean;
  /** compact only: show the plain-language stage hint next to the stage name */
  hint?: boolean;
  /** overrides the plain-language stage hint */
  note?: string;
  className?: string;
}) {
  if (status === 'CANCELLED') {
    return <p className={cn('font-mono text-[11px] uppercase tracking-wider text-red-700', className)}>Cancelled</p>;
  }
  const idx = PIPELINE.indexOf(status);
  const complete = status === 'COMPLETED';
  const stepNo = Math.min(idx + 1, PIPELINE.length);
  const stageNote = note ?? (attention && status === 'PROOF' ? 'Proof ready - your approval unlocks production.' : STAGE_HINT[status]);

  if (variant === 'compact') {
    return (
      <div className={cn('space-y-1.5', className)}>
        <ol className="flex w-full items-center gap-1" aria-label={`Order progress: stage ${stepNo} of ${PIPELINE.length}, ${STATUS_LABEL[status]}`}>
          {PIPELINE.map((s, i) => {
            const done = i < idx || complete;
            const current = i === idx && !complete;
            return (
              <li key={s} className="min-w-0 flex-1" aria-hidden>
                <div className={cn('h-1.5 rounded-full', done ? 'bg-forest' : current ? (attention ? 'bg-copper' : 'bg-ink') : 'bg-muted')} />
              </li>
            );
          })}
        </ol>
        <p className="flex flex-wrap items-center gap-x-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          <span className={cn('font-semibold', complete ? 'text-forest' : attention ? 'text-copper-700' : 'text-ink')}>
            {complete ? 'Completed' : `${stepNo}/${PIPELINE.length} · ${STATUS_LABEL[status]}`}
          </span>
          {hint && <span className="normal-case tracking-normal">{stageNote}</span>}
        </p>
      </div>
    );
  }

  return (
    <div className={className}>
      <ol className="grid grid-cols-6 gap-1 sm:gap-2" aria-label="Order progress">
        {PIPELINE.map((s, i) => {
          const done = i < idx || complete;
          const current = i === idx && !complete;
          const at = done || current ? reachedAt(history, s) : undefined;
          return (
            <li key={s} className="relative flex min-w-0 flex-col items-center text-center" aria-current={current ? 'step' : undefined}>
              {i > 0 && <span className={cn('absolute right-1/2 top-[17px] h-0.5 w-[calc(100%+0.5rem)] -translate-y-1/2', i <= idx || complete ? 'bg-forest' : 'bg-border')} aria-hidden />}
              <span
                className={cn(
                  'relative z-10 flex h-9 w-9 items-center justify-center rounded-full border-2 transition-colors [&_svg]:h-4 [&_svg]:w-4',
                  done && 'border-forest bg-forest text-paper',
                  current && (attention ? 'border-copper bg-copper text-paper ring-4 ring-copper-100' : 'border-ink bg-ink text-paper ring-4 ring-muted'),
                  !done && !current && 'border-border bg-card text-ink-300',
                )}
              >
                {done ? <Check strokeWidth={3} /> : STEP_ICON[s]}
              </span>
              <span className={cn('mt-2 w-full truncate font-mono text-[9px] uppercase tracking-wider sm:text-[10px]', current ? 'font-semibold text-ink' : done ? 'text-forest' : 'text-ink-300')}>
                <span className="sm:hidden">{SHORT_LABEL[s]}</span>
                <span className="hidden sm:inline">{STATUS_LABEL[s]}</span>
              </span>
              <span className="hidden h-4 font-mono text-[10px] text-muted-foreground sm:block">{current ? 'Now' : at ? formatDate(at) : ''}</span>
              <span className="sr-only">{done ? 'completed' : current ? 'current stage' : 'upcoming'}</span>
            </li>
          );
        })}
      </ol>
      <p className={cn('mt-4 flex items-baseline gap-2 text-sm', complete ? 'text-forest' : attention ? 'font-medium text-copper-700' : 'text-ink-600')}>
        <span className="shrink-0 whitespace-nowrap font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          {complete ? 'Done' : `Stage ${stepNo} of ${PIPELINE.length}`}
        </span>
        {stageNote}
      </p>
    </div>
  );
}
