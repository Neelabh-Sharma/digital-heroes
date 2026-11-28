import { Check } from 'lucide-react';
import { Badge } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { PIPELINE, type OrderStatus, type PaymentStatus, type ProofState, type ProofStatus } from '@/types/api';

const ORDER_LABEL: Record<OrderStatus, string> = {
  QUOTE: 'Quote',
  ORDER: 'Order',
  ARTWORK: 'Artwork',
  PROOF: 'Proof',
  PRODUCTION: 'Production',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
const ORDER_VARIANT: Record<OrderStatus, 'muted' | 'info' | 'warning' | 'copper' | 'forest' | 'default' | 'danger'> = {
  QUOTE: 'muted',
  ORDER: 'info',
  ARTWORK: 'warning',
  PROOF: 'copper',
  PRODUCTION: 'default',
  COMPLETED: 'forest',
  CANCELLED: 'danger',
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge variant={ORDER_VARIANT[status]}>{ORDER_LABEL[status]}</Badge>;
}

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const v = status === 'paid' ? 'forest' : status === 'failed' ? 'danger' : status === 'refunded' ? 'outline' : 'muted';
  return <Badge variant={v}>{status}</Badge>;
}

const PROOF_LABEL: Record<string, string> = {
  none: 'No proof yet',
  pending: 'Awaiting approval',
  awaiting_customer: 'Awaiting approval',
  draft: 'Draft',
  approved: 'Approved',
  changes_requested: 'Changes requested',
  superseded: 'Superseded',
};
export function ProofBadge({ state }: { state: ProofState | ProofStatus | 'superseded' }) {
  const v = state === 'approved' ? 'forest' : state === 'changes_requested' ? 'warning' : state === 'none' || state === 'draft' || state === 'superseded' ? 'muted' : 'copper';
  return <Badge variant={v}>{PROOF_LABEL[state] ?? state}</Badge>;
}

/** QUOTE -> ORDER -> ARTWORK -> PROOF -> PRODUCTION -> COMPLETED tracker. */
export function PipelineTracker({ status, compact }: { status: OrderStatus; compact?: boolean }) {
  const idx = PIPELINE.indexOf(status);
  if (status === 'CANCELLED') return <OrderStatusBadge status={status} />;
  return (
    <ol className={cn('flex w-full items-center', compact ? 'gap-1' : 'gap-2')} aria-label="Order pipeline">
      {PIPELINE.map((s, i) => {
        const done = i < idx || status === 'COMPLETED';
        const current = i === idx && status !== 'COMPLETED';
        return (
          <li key={s} className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className={cn('h-1.5 rounded-full transition-colors', done ? 'bg-forest' : current ? 'bg-copper' : 'bg-muted')} />
            {!compact && (
              <span className={cn('flex items-center gap-1 truncate font-mono text-[10px] uppercase tracking-wider', current ? 'text-copper-700 font-semibold' : done ? 'text-forest' : 'text-ink-300')}>
                {done && <Check className="h-3 w-3" />}
                {ORDER_LABEL[s]}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
