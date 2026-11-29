import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Money arrives from the API in integer minor units (paise). */
export function formatMoney(minor: number | undefined | null, currency = 'INR') {
  if (minor == null || Number.isNaN(minor)) return '-';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: 2 }).format(minor / 100);
}

export function formatDate(d: string | Date | undefined | null, withTime = false) {
  if (!d) return '-';
  const date = typeof d === 'string' ? new Date(d) : d;
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

export const mm = (v: number) => `${Number.isInteger(v) ? v : v.toFixed(1)} mm`;

/**
 * True when the page is loading in a hidden/background tab. Entrance animations are skipped then:
 * browsers pause animation frames for hidden pages, which would leave content stuck mid-fade.
 */
export const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
