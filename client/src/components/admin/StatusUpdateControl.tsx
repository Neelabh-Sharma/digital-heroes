/**
 * Admin pipeline control - only offers the transitions the server says are allowed (`allowedTransitions`).
 * PATCH /admin/orders/:id/status { to, note? }. Cancelling requires confirmation.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { OrderStatusBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Label, Textarea } from '@/components/ui/input';
import { errorMessage, patch } from '@/services/api';
import { cn } from '@/lib/utils';
import type { Order, OrderStatus } from '@/types/api';
import { STATUS_LABEL, qk } from '@/components/dashboard/lib';
import { ConfirmDialog } from '@/components/dashboard/ui';

export function StatusUpdateControl({ order }: { order: Order }) {
  const qc = useQueryClient();
  const allowed = order.allowedTransitions ?? [];
  const [to, setTo] = useState<OrderStatus | undefined>();
  const [note, setNote] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);

  const update = useMutation({
    mutationFn: (target: OrderStatus) => patch<Order>(`/admin/orders/${order._id}/status`, { to: target, note: note.trim() || undefined }),
    onSuccess: (_r, target) => {
      toast.success(`${order.orderNumber} moved to ${STATUS_LABEL[target]}`, { description: 'The customer has been notified.' });
      setTo(undefined);
      setNote('');
      setConfirmCancel(false);
      qc.invalidateQueries({ queryKey: qk.orders });
      qc.invalidateQueries({ queryKey: qk.admin });
      qc.invalidateQueries({ queryKey: qk.production });
    },
    onError: (e) => toast.error(errorMessage(e, 'Status change refused')),
  });

  if (!allowed.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No manual transitions available from <strong>{STATUS_LABEL[order.status]}</strong>.
        {order.status === 'QUOTE' && ' QUOTE → ORDER happens only when the payment webhook confirms payment.'}
        {order.status === 'PROOF' && !order.productionReady && ' Production unlocks once every item has an approved proof.'}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm">
        <OrderStatusBadge status={order.status} />
        <ArrowRight className="h-4 w-4 text-ink-300" />
        <span className="text-muted-foreground">{to ? STATUS_LABEL[to] : 'choose next stage'}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {allowed.map((s) => (
          <button
            key={s}
            onClick={() => setTo(s)}
            className={cn(
              'rounded-lg border px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors',
              to === s ? (s === 'CANCELLED' ? 'border-red-600 bg-red-600 text-white' : 'border-ink bg-ink text-paper') : 'bg-card hover:border-ink-300',
            )}
          >
            {STATUS_LABEL[s]}
          </button>
        ))}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="status-note">Note (visible in status history)</Label>
        <Textarea id="status-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="min-h-[64px]" />
      </div>
      <Button
        className="w-full"
        variant={to === 'CANCELLED' ? 'destructive' : 'default'}
        disabled={!to}
        loading={update.isPending && !confirmCancel}
        onClick={() => (to === 'CANCELLED' ? setConfirmCancel(true) : to && update.mutate(to))}
      >
        {to ? `Move to ${STATUS_LABEL[to]}` : 'Select a stage'}
      </Button>
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={`Cancel ${order.orderNumber}?`}
        description={order.paymentStatus === 'paid' ? 'This order is paid. Cancelling does not refund automatically - issue any refund in Stripe separately.' : 'The customer will be notified. This cannot be undone.'}
        confirmLabel="Cancel order"
        destructive
        loading={update.isPending}
        onConfirm={() => update.mutate('CANCELLED')}
      />
    </div>
  );
}
