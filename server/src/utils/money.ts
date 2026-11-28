/** All money is stored and computed in integer minor units (paise/pence) to avoid float drift. */
export const toMinor = (major: number) => Math.round(major * 100);
export const toMajor = (minor: number) => minor / 100;
export const roundMinor = (v: number) => Math.round(v);
export function formatMoney(minor: number, currency = 'INR') {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency.toUpperCase() }).format(minor / 100);
}
