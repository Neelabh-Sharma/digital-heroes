import type { Order, OrderItem, Proof } from '@/types/api';
import { refId } from '@/components/dashboard/lib';

/** Normalised display info for a proof whose order / orderItem may or may not be populated. */
export function proofMeta(p: Proof) {
  const order = typeof p.order === 'object' ? (p.order as Pick<Order, '_id' | 'orderNumber' | 'status'>) : undefined;
  const item = typeof p.orderItem === 'object' ? (p.orderItem as Pick<OrderItem, '_id' | 'lineNumber' | 'productSnapshot' | 'configuration'>) : undefined;
  return {
    orderId: refId(p.order),
    orderNumber: order?.orderNumber,
    orderStatus: order?.status,
    lineNumber: item?.lineNumber,
    productName: item?.productSnapshot?.name ?? 'Order item',
    categoryName: item?.productSnapshot?.categoryName,
    size: item?.configuration ? `${item.configuration.widthMm}×${item.configuration.heightMm} mm` : undefined,
    quantity: item?.configuration?.quantity,
  };
}

export function proofTitle(p: Proof) {
  const m = proofMeta(p);
  return `${m.productName}${m.orderNumber ? ` · ${m.orderNumber}` : ''}${m.lineNumber ? ` / L${m.lineNumber}` : ''}`;
}
