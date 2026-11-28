/**
 * Cart (persisted locally). Holds configurations + artwork references only.
 * Displayed prices are server quotes; the server re-prices everything at order creation,
 * so nothing here is trusted for payment.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { OrderItemInput, PriceQuote } from '@/types/api';

export interface CartLine {
  key: string;
  item: OrderItemInput;
  productName: string;
  productSlug: string;
  categoryName: string;
  image?: string;
  materialName?: string;
  finishName?: string;
  optionSummary?: string[];
  artworkLabel: string; // e.g. "Design: Club bib v3" / "Upload: logo.pdf"
  quote?: PriceQuote; // last server quote, for display only
  addedAt: number;
}

interface CartState {
  lines: CartLine[];
  add: (line: Omit<CartLine, 'key' | 'addedAt'>) => void;
  update: (key: string, patch: Partial<CartLine>) => void;
  remove: (key: string) => void;
  clear: () => void;
}

export const useCart = create<CartState>()(
  persist(
    (set) => ({
      lines: [],
      add: (line) => set((s) => ({ lines: [...s.lines, { ...line, key: crypto.randomUUID(), addedAt: Date.now() }] })),
      update: (key, patch) => set((s) => ({ lines: s.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) })),
      remove: (key) => set((s) => ({ lines: s.lines.filter((l) => l.key !== key) })),
      clear: () => set({ lines: [] }),
    }),
    { name: 'dh-cart-v1' },
  ),
);
