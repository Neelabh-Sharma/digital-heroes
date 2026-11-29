/**
 * Shared helpers for the customer dashboard and admin console (C3).
 * Kept framework-light: thin wrappers over `@/services/api` plus small formatting utilities.
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { AxiosError } from 'axios';
import { errorCode, errorMessage, getPage, http, post } from '@/services/api';
import type { CheckoutSession, Order, OrderStatus, PageMeta } from '@/types/api';

export const ACTIVE_STATUSES: OrderStatus[] = ['QUOTE', 'ORDER', 'ARTWORK', 'PROOF', 'PRODUCTION'];
export const PAST_STATUSES: OrderStatus[] = ['COMPLETED', 'CANCELLED'];
export const ALL_STATUSES: OrderStatus[] = [...ACTIVE_STATUSES, ...PAST_STATUSES];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  QUOTE: 'Quote',
  ORDER: 'Order',
  ARTWORK: 'Artwork',
  PROOF: 'Proof',
  PRODUCTION: 'Production',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

/** Query-key roots so mutations can invalidate consistently. */
export const qk = {
  notifications: ['notifications'] as const,
  unread: ['notifications', 'unread-count'] as const,
  orders: ['orders'] as const,
  order: (id: string) => ['orders', id] as const,
  proofs: ['proofs'] as const,
  proof: (id: string) => ['proofs', id] as const,
  designs: ['designs'] as const,
  invoices: ['invoices'] as const,
  admin: ['admin'] as const,
  production: ['production'] as const,
  products: ['products'] as const,
  pricingRules: ['pricing-rules'] as const,
  templates: ['templates'] as const,
};

export interface Paged<T> {
  data: T[];
  meta: PageMeta;
}

/**
 * GET a list endpoint and always return `{ data, meta }`, even if the server answers with a bare array
 * (no meta) - keeps pagination components simple while backends settle.
 */
export async function fetchPage<T>(url: string, params?: Record<string, unknown>): Promise<Paged<T>> {
  const clean = params ? Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null)) : undefined;
  const r = await getPage<T>(url, clean);
  const data = Array.isArray(r.data) ? r.data : [];
  const limit = Number(clean?.limit ?? r.meta?.limit ?? (data.length || 20));
  const meta: PageMeta = r.meta ?? { page: 1, limit, total: data.length, pages: 1 };
  return { data, meta: { ...meta, pages: meta.pages ?? Math.max(1, Math.ceil(meta.total / (meta.limit || 1))) } };
}

export function httpStatus(err: unknown): number | undefined {
  return (err as AxiosError)?.response?.status;
}

/**
 * Open a signed URL obtained asynchronously in a new tab.
 * A blank tab is opened synchronously (inside the click handler) so popup blockers allow it,
 * then pointed at the URL once the API responds.
 */
export async function openSignedUrl(fetchUrl: () => Promise<{ url: string; fileName?: string }>, label = 'file') {
  const win = window.open('', '_blank');
  try {
    const { url } = await fetchUrl();
    if (!url) throw new Error(`No download link returned for this ${label}`);
    if (win) {
      win.opener = null;
      win.location.href = url;
    } else {
      window.location.assign(url);
    }
  } catch (err) {
    win?.close();
    toast.error(errorMessage(err, `Could not open ${label}`));
  }
}

/**
 * Starts Stripe Checkout for an order and redirects. Handles the honest "payments not configured"
 * response (503 PAYMENTS_NOT_CONFIGURED) with a clear message instead of pretending.
 * Returns true when a redirect is happening.
 */
export async function startCheckout(orderId: string): Promise<boolean> {
  try {
    const session = await post<CheckoutSession>('/payments/checkout-session', { orderId });
    if (!session?.url) throw new Error('Payment provider did not return a checkout link');
    window.location.assign(session.url);
    return true;
  } catch (err) {
    if (errorCode(err) === 'PAYMENTS_NOT_CONFIGURED' || httpStatus(err) === 503) {
      toast.error('Online payments are not configured on this server yet', {
        description: 'Your order is saved as a quote. Please contact us to pay, or try again later.',
        duration: 8000,
      });
    } else {
      toast.error(errorMessage(err, 'Could not start checkout'));
    }
    return false;
  }
}

/** Order.customer can be an id or a populated subset - normalise for display. */
export function customerOf(order: Order): { id?: string; name: string; email: string } {
  const c = order.customer;
  if (c && typeof c === 'object') return { id: c._id ?? c.id, name: c.name ?? order.customerDetails?.name ?? '-', email: c.email ?? order.customerDetails?.email ?? '' };
  return { id: typeof c === 'string' ? c : undefined, name: order.customerDetails?.name ?? '-', email: order.customerDetails?.email ?? '' };
}

/** Accepts either a populated ref or an id and returns the id. */
export function refId(v: unknown): string | undefined {
  if (!v) return undefined;
  if (typeof v === 'string') return v;
  if (typeof v === 'object') {
    const o = v as { _id?: string; id?: string };
    return o._id ?? o.id;
  }
  return undefined;
}

export function titleCaseSlug(slug: string) {
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function formatBytes(n?: number) {
  if (n == null) return '-';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function relativeTime(d: string | Date | undefined) {
  if (!d) return '';
  const t = typeof d === 'string' ? new Date(d).getTime() : d.getTime();
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(t).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

/** Rupees (decimal, as typed by admins) <-> paise (integer minor units stored by the API). */
export const toPaise = (rupees: number) => Math.round(rupees * 100);
export const toRupees = (paise: number | undefined) => (paise == null ? 0 : paise / 100);

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Authenticated download of a non-JSON response (e.g. CSV export) as a browser file. */
export async function downloadAuthenticated(url: string, params: Record<string, unknown>, fallbackName: string) {
  const r = await http.get<Blob>(url, { params, responseType: 'blob' });
  const dispo = String(r.headers['content-disposition'] ?? '');
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(dispo);
  const name = match ? decodeURIComponent(match[1]) : fallbackName;
  const href = URL.createObjectURL(r.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** Blob error bodies (responseType: 'blob') hide the JSON envelope - decode it for a readable message. */
export async function blobErrorMessage(err: unknown, fallback: string) {
  const data = (err as AxiosError)?.response?.data;
  if (data instanceof Blob) {
    try {
      const body = JSON.parse(await data.text());
      return body?.error?.message ?? fallback;
    } catch {
      return fallback;
    }
  }
  return errorMessage(err, fallback);
}

export function isoDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
