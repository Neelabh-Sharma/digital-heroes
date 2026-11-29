import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { GalleryItem } from '@/types/api';
import { useGallery } from '@/hooks/useCatalog';
import { ProductImage } from '@/components/product/ProductCard';
import { Ruler, SpecLabel } from '@/components/site/Decor';
import { useNavDivisions } from '@/components/site/useNavDivisions';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { EmptyState, ErrorState } from '@/components/common/PageHeader';
import { errorMessage } from '@/services/api';
import { cn } from '@/lib/utils';

export default function GalleryPage() {
  useDocumentTitle('Gallery');
  const divisions = useNavDivisions();
  const [filter, setFilter] = useState<string | undefined>();
  const { data, isLoading, error, refetch } = useGallery(filter);
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const items = data ?? [];
  const divisionName = (slug: string) => divisions.find((d) => d.slug === slug)?.name ?? slug;

  return (
    <div>
      <section className="grid-paper border-b border-ink/10">
        <div className="container py-12 sm:py-16">
          <SpecLabel k="Gallery" v="Recent jobs, photographed off the press" />
          <h1 className="mt-4 max-w-3xl font-display text-4xl font-bold leading-[1.05] text-ink sm:text-5xl">Work we’re proud to put our name on.</h1>
          <p className="mt-4 max-w-2xl text-lg text-ink-600">A selection from every division. Tap a piece to see the specification it was produced to.</p>
          <div className="-mx-4 mt-8 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filter by division">
            {[{ slug: undefined as string | undefined, name: 'All work' }, ...divisions.map((d) => ({ slug: d.slug as string | undefined, name: d.name }))].map((d) => (
              <button
                key={d.slug ?? 'all'}
                type="button"
                aria-pressed={filter === d.slug}
                onClick={() => setFilter(d.slug)}
                className={cn(
                  'inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-sm font-medium transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:px-3.5',
                  filter === d.slug ? 'border-ink bg-ink text-paper' : 'border-ink/15 bg-card text-ink-600 hover:border-ink/40',
                )}
              >
                {d.name}
              </button>
            ))}
          </div>
        </div>
        <Ruler />
      </section>

      <section className="container py-12">
        {error ? (
          <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />
        ) : isLoading ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="overflow-hidden rounded-xl border border-ink/10 bg-card" aria-hidden>
                <Skeleton className="aspect-[4/3] rounded-none" />
                <div className="space-y-1.5 p-3 sm:p-4">
                  <Skeleton className="h-2.5 w-20" />
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="Nothing here yet"
            description="We haven’t photographed work from this division yet."
            action={
              <Button variant="outline" onClick={() => setFilter(undefined)}>
                Show all work
              </Button>
            }
          />
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
            {items.map((g, i) => (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => setOpenIdx(i)}
                  className="group block w-full overflow-hidden rounded-xl border border-ink/10 bg-card text-left shadow-card transition hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`Open ${g.title}`}
                >
                  <ProductImage src={g.image} alt={g.title} className="aspect-[4/3]" imgClassName="transition-transform duration-700 group-hover:scale-105" />
                  <span className="block p-3 sm:p-4">
                    <span className="block font-mono text-[9.5px] uppercase tracking-[0.16em] text-copper-700">{divisionName(g.categorySlug)}</span>
                    <span className="mt-0.5 block text-sm font-semibold leading-snug text-ink sm:text-base">{g.title}</span>
                    {g.client && <span className="block truncate text-xs text-ink-400">{g.client}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Lightbox items={items} index={openIdx} onIndex={setOpenIdx} divisionName={divisionName} />
    </div>
  );
}

function Lightbox({ items, index, onIndex, divisionName }: { items: GalleryItem[]; index: number | null; onIndex: (i: number | null) => void; divisionName: (s: string) => string }) {
  const item = index != null ? items[index] : undefined;
  const go = (d: number) => index != null && items.length && onIndex((index + d + items.length) % items.length);

  useEffect(() => {
    if (index == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onIndex(null)}>
      <DialogContent className="max-w-4xl gap-0 overflow-hidden p-0 sm:grid-cols-[1.4fr_1fr]">
        {item && (
          <>
            <div className="relative bg-paper-200">
              <ProductImage src={item.image} alt={item.title} className="aspect-[4/3] h-full" imgClassName="object-contain" />
              {items.length > 1 && (
                <div className="absolute inset-x-3 bottom-3 flex justify-between">
                  <Button size="icon" variant="outline" className="rounded-full" onClick={() => go(-1)} aria-label="Previous piece">
                    <ChevronLeft />
                  </Button>
                  <Button size="icon" variant="outline" className="rounded-full" onClick={() => go(1)} aria-label="Next piece">
                    <ChevronRight />
                  </Button>
                </div>
              )}
            </div>
            <div className="flex flex-col p-6">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-copper-700">{divisionName(item.categorySlug)}</span>
              <DialogTitle className="mt-1 pr-6 text-2xl">{item.title}</DialogTitle>
              {item.client && <p className="mt-1 text-sm text-ink-400">for {item.client}</p>}
              <DialogDescription className="mt-3 leading-relaxed">{item.description ?? 'Produced in our studio.'}</DialogDescription>
              {item.specs && item.specs.length > 0 && (
                <ul className="mt-5 space-y-1.5 border-t border-dashed border-ink/15 pt-4">
                  {item.specs.map((s) => (
                    <li key={s} className="font-mono text-[11px] uppercase tracking-wider text-ink-600">
                      · {s}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-auto pt-6">
                <Button asChild className="w-full">
                  <Link to={`/products/${item.categorySlug}`} onClick={() => onIndex(null)}>
                    Make something like this <ArrowRight />
                  </Link>
                </Button>
                <p className="mt-2 text-center font-mono text-[10px] uppercase tracking-wider text-ink-400">
                  {(index ?? 0) + 1} / {items.length} · use ← → keys
                </p>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
