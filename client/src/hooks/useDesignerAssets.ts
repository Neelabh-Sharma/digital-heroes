/**
 * Artwork assets used by image elements. Signed preview URLs are short-lived, so they are
 * fetched per id (GET /uploads/:id) and refreshed periodically; freshly uploaded files are
 * seeded into the cache so they render instantly.
 */
import { useMemo, useEffect, useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { get } from '@/services/api';
import type { ArtworkFile, DesignElement } from '@/types/api';
import { clearMeasureCache, loadDesignerFonts } from '@/utils/designText';

export const assetKey = (id: string) => ['designer', 'upload', id] as const;

export function useSeedAsset() {
  const qc = useQueryClient();
  return (file: ArtworkFile) => qc.setQueryData(assetKey(file._id), file);
}

export function useDesignerAssets(elements: DesignElement[]): Record<string, ArtworkFile | undefined> {
  const ids = useMemo(() => Array.from(new Set(elements.filter((e) => e.type === 'image' && e.artworkFile).map((e) => e.artworkFile as string))).sort(), [elements]);
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: assetKey(id),
      queryFn: () => get<ArtworkFile>(`/uploads/${id}`),
      staleTime: 4 * 60_000, // signed URLs expire; refetch well before
      refetchInterval: 8 * 60_000,
      retry: 1,
    })),
  });
  const stamp = results.map((r) => r.dataUpdatedAt).join(',');
  return useMemo(() => {
    const out: Record<string, ArtworkFile | undefined> = {};
    ids.forEach((id, i) => (out[id] = results[i]?.data));
    return out;
    // `stamp` changes whenever any asset query resolves / refreshes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, stamp]);
}

/** Loads the seven designer fonts; returns a counter that increments when fonts become ready. */
export function useDesignerFonts(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    loadDesignerFonts().then(() => alive && setTick((t) => t + 1));
    const onDone = () => {
      clearMeasureCache();
      if (alive) setTick((t) => t + 1);
    };
    document.fonts?.addEventListener?.('loadingdone', onDone);
    return () => {
      alive = false;
      document.fonts?.removeEventListener?.('loadingdone', onDone);
    };
  }, []);
  return tick;
}
