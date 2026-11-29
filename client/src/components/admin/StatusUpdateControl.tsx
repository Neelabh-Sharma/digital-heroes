/**
 * Admin pipeline control - only offers the transitions the server says are allowed (`allowedTransitions`).
 * PATCH /admin/orders/:id/status { to, note? }. Every move is confirmed (the customer is notified);
 * a refused move (e.g. a proof gate) is shown inline with the server's reason, not just as a toast.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Lock, X } from 'lucide-react';
import { toast } from 'sonner';
import { OrderStatusBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Label, Textarea } from '@/components/ui/input';
import { Tooltip } from '@/components/ui/misc';
import { errorCode, errorMessage, patch } from '@/services/api';
import { cn } from '@/lib/utils';
import type { Order, OrderStatus } from '@/types/api';
import { STATUS_LABEL, qk } from '@/components/dashboard/lib';
import { ConfirmDialog } from '@/components/dashboard/ui';

/** What the customer / studio should expect from each move - shown in the confirmation. */
const MOVE_COPY: Partial<Record<OrderStatus, string>> = {
  ARTWORK: 'The job goes back to the studio for artwork preparation or revision.',
  PROOF: 'The customer is asked to review and approve the proof for every item.',
  PRODUCTION: 'Print-ready files are generated and the job is released to the press.',
  COMPLETED: 'The job is marked finished. Completed orders cannot re-enter production.',
};

const GATE_HINT: Record<string, string> = {
  PRODUCTION_NOT_READY: 'Production unlocks only when every item has an approved proof.',
  PROOFS_NOT_ISSUED: 'Issue a proof for every item before moving the order to Proof.',
  PAYMENT_REQUIRED: 'This order has not been paid yet.',
  ILLEGAL_TRANSITION: 'That move is not allowed from the current stage - the order may have changed. Refresh and try again.',
};

export function StatusUpdateControl({ order }: { order: Order }) {
  const qc = useQueryClient();
  const allowed = order.allowedTransitions ?? [];
  const [to, setTo] = useState<OrderStatus | undefined>();
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [refusal, setRefusal] = useState<{ target: OrderStatus; message: string; hint?: string } | null>(null);
  // PROOF -> PRODUCTION is filtered out server-side until every proof is approved; show it locked so the gate is visible.
  const lockedProduction = order.status === 'PROOF' && !order.productionReady && !allowed.includes('PRODUCTION');

  const update = useMutation({
    mutationFn: (target: OrderStatus) => patch<Order>(`/admin/orders/${order._id}/status`, { to: target, note: note.trim() || undefined }),
    onSuccess: (_r, target) => {
      toast.success(`${order.orderNumber} moved to ${STATUS_LABEL[target]}`, { description: 'The customer has been notified.' });
      setTo(undefined);
      setNote('');
      setConfirming(false);
      setRefusal(null);
      qc.invalidateQueries({ queryKey: qk.orders });
      qc.invalidateQueries({ queryKey: qk.admin });
      qc.invalidateQueries({ queryKey: qk.production });
    },
    onError: (e, target) => {
      const code = errorCode(e);
      setConfirming(false);
      setRefusal({ target, message: errorMessage(e, 'Status change refused'), hint: code ? GATE_HINT[code] : undefined });
      toast.error(`Could not move to ${STATUS_LABEL[target]}`);
    },
  });

  if (!allowed.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No manual transitions available from <strong>{STATUS_LABEL[order.status]}</strong>.
        {order.status === 'QUOTE' && ' QUOTE → ORDER happens only when the payment webhook confirms payment.'}
        {(order.status === 'COMPLETED' || order.status === 'CANCELLED') && ' This job is closed.'}
      </p>
    );
  }

  const cancelling = to === 'CANCELLED';

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm">
        <OrderStatusBadge status={order.status} />
        <ArrowRight className="h-4 w-4 text-ink-300" aria-hidden />
        {to ? <OrderStatusBadge status={to} /> : <span className="text-muted-foreground">choose next stage</span>}
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Next stage">
        {allowed.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={to === s}
            onClick={() => {
              setTo(s);
              setRefusal(null);
            }}
            className={cn(
              'h-9 rounded-lg border px-3 font-mono text-[11px] uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              to === s ? (s === 'CANCELLED' ? 'border-red-600 bg-red-600 text-white' : 'border-ink bg-ink text-paper') : s === 'CANCELLED' ? 'bg-card text-red-700 hover:border-red-300' : 'bg-card hover:border-ink-300',
            )}
          >
            {STATUS_LABEL[s]}
          </button>
        ))}
        {lockedProduction && (
          <Tooltip content="Unlocks when every item has an approved proof">
            <span className="inline-flex h-9 cursor-not-allowed items-center gap-1.5 rounded-lg border border-dashed px-3 font-mono text-[11px] uppercase tracking-wider text-ink-300" aria-disabled="true">
              <Lock className="h-3 w-3" /> Production
            </span>
          </Tooltip>
        )}
      </div>
      {lockedProduction && (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Lock className="mt-0.5 h-3 w-3 shrink-0" /> Production is locked until the customer approves every proof.
        </p>
      )}

      {refusal && (
        <div role="alert" className="relative rounded-lg border border-red-200 bg-red-50 p-3 pr-8 text-sm text-red-800">
          <button type="button" onClick={() => setRefusal(null)} className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded text-red-700 hover:bg-red-100" aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">Move to {STATUS_LABEL[refusal.target]} refused</p>
              <p className="text-xs">{refusal.message}</p>
              {refusal.hint && <p className="text-xs text-red-700/90">{refusal.hint}</p>}
              {refusal.target === 'PRODUCTION' && (
                <Link to="/admin/proofs" className="inline-block text-xs font-semibold underline underline-offset-2">
                  Review proofs
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="status-note">Note (optional, visible in status history)</Label>
        <Textarea id="status-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="min-h-[64px]" placeholder={cancelling ? 'Why is this order being cancelled?' : 'e.g. Artwork revised per customer email'} />
      </div>
      <Button className="w-full" variant={cancelling ? 'destructive' : 'default'} disabled={!to} loading={update.isPending} onClick={() => to && setConfirming(true)}>
        {to ? (cancelling ? 'Cancel order…' : `Move to ${STATUS_LABEL[to]}…`) : 'Select a stage'}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(o) => !update.isPending && setConfirming(o)}
        title={cancelling ? `Cancel ${order.orderNumber}?` : `Move ${order.orderNumber} to ${to ? STATUS_LABEL[to] : ''}?`}
        description={
          <div className="space-y-2">
            {cancelling ? (
              <p>{order.paymentStatus === 'paid' ? 'This order is paid. Cancelling does not refund automatically - issue any refund in Stripe separately.' : 'The customer will be notified. This cannot be undone.'}</p>
            ) : (
              <p>{(to && MOVE_COPY[to]) ?? 'The order moves to the next stage.'} The customer is notified.</p>
            )}
            {note.trim() && (
              <p className="rounded-md bg-muted px-2.5 py-1.5 text-xs text-ink-600">
                Note: <span className="italic">{note.trim()}</span>
              </p>
            )}
          </div>
        }
        confirmLabel={cancelling ? 'Cancel order' : `Move to ${to ? STATUS_LABEL[to] : ''}`}
        destructive={cancelling}
        loading={update.isPending}
        onConfirm={() => to && update.mutate(to)}
      />
    </div>
  );
}
