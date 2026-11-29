/** Right-hand drawer with a customer's profile, stats, recent orders and activate/deactivate control. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Power } from 'lucide-react';
import { toast } from 'sonner';
import { OrderStatusBadge } from '@/components/common/StatusBadge';
import { Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { errorMessage, get, patch } from '@/services/api';
import { useAuth } from '@/store/auth';
import { formatDate, formatMoney } from '@/lib/utils';
import { qk } from '@/components/dashboard/lib';
import { ConfirmDialog, Spec } from '@/components/dashboard/ui';
import { normaliseCustomerDetail, type AdminCustomer } from './adminTypes';

export function CustomerDrawer({ customer, onClose }: { customer: AdminCustomer | null; onClose: () => void }) {
  const qc = useQueryClient();
  const me = useAuth((s) => s.user);
  const id = customer?._id ?? customer?.id ?? '';
  const [confirm, setConfirm] = useState(false);
  const detail = useQuery({ queryKey: [...qk.admin, 'customer', id], queryFn: () => get<unknown>(`/admin/customers/${id}`), enabled: !!id, select: normaliseCustomerDetail });

  const c = { ...customer, ...(detail.data?.customer ?? {}) } as AdminCustomer;
  const active = c.isActive !== false;
  const isSelf = me?.id === id;

  const toggle = useMutation({
    mutationFn: () => patch(`/admin/users/${id}`, { isActive: !active }),
    onSuccess: () => {
      toast.success(active ? 'Account deactivated' : 'Account reactivated');
      setConfirm(false);
      qc.invalidateQueries({ queryKey: qk.admin });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not update account')),
  });

  const orders = detail.data?.orders ?? [];
  const orderCount = detail.data?.stats?.orderCount ?? c.orderCount ?? orders.length;
  const spent = detail.data?.stats?.totalSpent ?? c.totalSpent;

  return (
    <Dialog open={!!customer} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="left-auto right-0 top-0 h-full max-h-screen w-full max-w-md translate-x-0 translate-y-0 content-start rounded-none border-y-0 border-r-0 duration-200 data-[state=closed]:slide-out-to-right-full data-[state=open]:slide-in-from-right-full data-[state=open]:zoom-in-100 sm:w-[28rem]">
        <DialogHeader>
          <div className="eyebrow">Customer</div>
          <DialogTitle className="pr-6">{c.name}</DialogTitle>
          <DialogDescription>{c.email}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Badge variant={active ? 'forest' : 'danger'}>{active ? 'Active' : 'Deactivated'}</Badge>
          {c.role && <Badge variant="outline">{c.role}</Badge>}
        </div>
        <dl className="grid grid-cols-2 gap-4 rounded-lg border bg-paper-50 p-4">
          <Spec label="Orders">{orderCount ?? '-'}</Spec>
          <Spec label="Total spent">{spent != null ? formatMoney(spent) : '-'}</Spec>
          <Spec label="Phone">{c.phone || '-'}</Spec>
          <Spec label="Company">{c.company || '-'}</Spec>
          <Spec label="Joined">{formatDate(c.createdAt)}</Spec>
          <Spec label="Last login">{formatDate(c.lastLoginAt, true)}</Spec>
          <Spec label="Address" className="col-span-2">
            {[c.address?.line1, c.address?.line2, c.address?.city, c.address?.state, c.address?.postalCode, c.address?.country].filter(Boolean).join(', ') || '-'}
          </Spec>
        </dl>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="eyebrow">Recent orders</h3>
            <Link to={`/admin/orders?customer=${id}`} onClick={onClose} className="text-xs font-semibold text-copper-700 hover:underline">
              All orders →
            </Link>
          </div>
          {detail.isLoading ? (
            <Skeleton className="h-24" />
          ) : detail.isError ? (
            <p className="text-sm text-red-700">{errorMessage(detail.error)}</p>
          ) : !orders.length ? (
            <p className="text-sm text-muted-foreground">No orders yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {orders.slice(0, 8).map((o) => (
                <li key={o._id}>
                  <Link to={`/admin/orders/${o._id}`} onClick={onClose} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50">
                    <span className="font-mono text-xs font-semibold">{o.orderNumber}</span>
                    <OrderStatusBadge status={o.status} />
                    <span className="ml-auto tabular-nums">{formatMoney(o.totals?.total, o.currency)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t pt-4">
          <Button variant={active ? 'outline' : 'secondary'} className={active ? 'w-full border-red-200 text-red-700 hover:bg-red-50' : 'w-full'} disabled={isSelf} onClick={() => setConfirm(true)}>
            <Power /> {active ? 'Deactivate account' : 'Reactivate account'}
          </Button>
          {isSelf && <p className="mt-2 text-xs text-muted-foreground">You cannot change your own account here.</p>}
        </div>

        <ConfirmDialog
          open={confirm}
          onOpenChange={setConfirm}
          title={active ? `Deactivate ${c.name}?` : `Reactivate ${c.name}?`}
          description={active ? 'They will be signed out and unable to sign in or place orders. Existing orders are kept.' : 'They will be able to sign in and order again.'}
          confirmLabel={active ? 'Deactivate' : 'Reactivate'}
          destructive={active}
          loading={toggle.isPending}
          onConfirm={() => toggle.mutate()}
        />
      </DialogContent>
    </Dialog>
  );
}
