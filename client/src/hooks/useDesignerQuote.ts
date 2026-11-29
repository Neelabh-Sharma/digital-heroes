/**
 * Live server quote for the designer's current configuration (POST /pricing/quote).
 * Debounced so typing a quantity does not fire a request per keystroke.
 */
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { post } from '@/services/api';
import type { PriceQuote, QuoteRequest } from '@/types/api';

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useDesignerQuote(req: QuoteRequest | null) {
  const key = req ? JSON.stringify(req) : null;
  const debounced = useDebounced(key, 300);
  return useQuery({
    queryKey: ['designer', 'quote', debounced],
    queryFn: () => post<PriceQuote>('/pricing/quote', JSON.parse(debounced as string) as QuoteRequest),
    enabled: !!debounced,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
  });
}
