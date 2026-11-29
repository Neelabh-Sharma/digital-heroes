import type { Order, OrderStatus, PaymentStatus } from '@/types/api';
import { fetchPage, httpStatus, type Paged } from '@/components/dashboard/lib';

export interface OrderListParams {
  page?: number;
  limit?: number;
  /** a single status, or a set (sent comma-separated) */
  statuses?: OrderStatus[];
  paymentStatus?: PaymentStatus | '';
  // admin-only filters
  q?: string;
  customer?: string;
  category?: string;
  from?: string;
  to?: string;
  archived?: boolean;
}

/**
 * GET /orders with filters. A status *set* is sent comma-separated (`status=ORDER,ARTWORK`);
 * if the server rejects that (400/422) we fall back to one unfiltered page and filter client-side,
 * so the UI keeps working while the API settles. `paymentStatus` is sent and also applied client-side.
 */
export async function fetchOrders(p: OrderListParams): Promise<Paged<Order>> {
  const base = {
    page: p.page ?? 1,
    limit: p.limit ?? 20,
    paymentStatus: p.paymentStatus || undefined,
    q: p.q || undefined,
    customer: p.customer || undefined,
    category: p.category || undefined,
    from: p.from || undefined,
    to: p.to || undefined,
    archived: p.archived ? 'true' : undefined,
  };
  const applyPayment = (r: Paged<Order>) => (p.paymentStatus ? { ...r, data: r.data.filter((o) => o.paymentStatus === p.paymentStatus) } : r);
  const statuses = p.statuses ?? [];
  if (statuses.length <= 1) return applyPayment(await fetchPage<Order>('/orders', { ...base, status: statuses[0] }));
  try {
    return applyPayment(await fetchPage<Order>('/orders', { ...base, status: statuses.join(',') }));
  } catch (err) {
    const s = httpStatus(err);
    if (s !== 400 && s !== 422) throw err;
    const r = await fetchPage<Order>('/orders', { ...base, limit: 100, page: 1 });
    const data = r.data.filter((o) => statuses.includes(o.status));
    return applyPayment({ data, meta: { page: 1, limit: data.length || 1, total: data.length, pages: 1 } });
  }
}
