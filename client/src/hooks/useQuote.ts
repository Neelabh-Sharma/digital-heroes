/**
 * Live server pricing. The client never computes prices: every configuration change is
 * debounced (~250 ms) and sent to POST /pricing/quote; React Query caches identical
 * configurations and keeps the previous quote on screen while the next one loads.
 */
import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AxiosError } from 'axios';
import { errorMessage, post } from '@/services/api';
import type { ApiErrorBody, PriceQuote, QuoteRequest } from '@/types/api';

export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export const fetchQuote = (req: QuoteRequest) => post<PriceQuote>('/pricing/quote', req);

/** Stable cache key: options sorted so {a,b} and {b,a} share a cache entry. */
export function quoteKey(req: QuoteRequest | null) {
  if (!req) return ['quote', null] as const;
  const opts = req.options ? Object.fromEntries(Object.entries(req.options).sort(([a], [b]) => a.localeCompare(b))) : undefined;
  return ['quote', { ...req, options: opts }] as const;
}

export interface QuoteFieldError {
  path: string;
  message: string;
}

/** Splits an API error into a message + per-field details (422 VALIDATION / pricing errors). */
export function quoteErrorInfo(err: unknown): { message: string; fields: QuoteFieldError[]; status?: number } | null {
  if (!err) return null;
  const e = err as AxiosError<ApiErrorBody>;
  const details = e.response?.data?.error?.details;
  const fields = Array.isArray(details)
    ? (details as unknown[]).filter((d): d is QuoteFieldError => !!d && typeof d === 'object' && 'message' in (d as object)).map((d) => ({ path: String(d.path ?? ''), message: String(d.message) }))
    : [];
  return { message: e.response?.data?.error?.message ?? errorMessage(err), fields, status: e.response?.status };
}

/**
 * @param request the configuration to price, or null while the configuration is invalid client-side
 */
export function useQuote(request: QuoteRequest | null, { debounceMs = 250 }: { debounceMs?: number } = {}) {
  const debounced = useDebouncedValue(request, debounceMs);
  const key = useMemo(() => quoteKey(debounced), [debounced]);
  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchQuote(debounced!),
    enabled: !!debounced,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    // a 422 is a configuration problem, not a transient failure
    retry: (count, err) => (err as AxiosError)?.response?.status !== 422 && count < 1,
  });
  // "pending" = the user changed something and the debounce has not fired yet
  const pending = JSON.stringify(quoteKey(request)) !== JSON.stringify(key);
  return {
    quote: request ? query.data : undefined,
    isUpdating: pending || query.isFetching,
    isInitialLoading: query.isLoading,
    error: query.isError && !pending ? quoteErrorInfo(query.error) : null,
    refetch: query.refetch,
  };
}
