import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search, X } from 'lucide-react';
import { useProducts } from '@/hooks/useCatalog';
import { ProductCard, ProductCardSkeleton } from '@/components/product/ProductCard';
import { useNavDivisions } from '@/components/site/useNavDivisions';
import { Reveal, Ruler, SpecLabel } from '@/components/site/Decor';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { EmptyState, ErrorState } from '@/components/common/PageHeader';
import { errorMessage } from '@/services/api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export default function CataloguePage() {
  useDocumentTitle('Catalogue');
  const divisions = useNavDivisions();
  const { data: products, isLoading, error, refetch } = useProducts();
  const [q, setQ] = useState('');
  const [division, setDivision] = useState<string>('all');

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (products ?? []).filter(
      (p) =>
        (division === 'all' || p.category?.slug === division) &&
        (!needle || [p.name, p.summary, p.category?.name, ...(p.tags ?? [])].some((s) => s?.toLowerCase().includes(needle))),
    );
  }, [products, q, division]);

  const groups = divisions.map((d) => ({ ...d, items: filtered.filter((p) => p.category?.slug === d.slug) })).filter((g) => g.items.length > 0);

  return (
    <div>
      <section className="grid-paper border-b border-ink/10">
        <div className="container py-12 sm:py-16">
          <SpecLabel k="Catalogue" v={products ? `${products.length} products · 6 divisions` : '6 divisions'} />
          <h1 className="mt-4 max-w-3xl font-display text-4xl font-bold leading-[1.05] text-ink sm:text-5xl">Every product is a parameter set, not a SKU.</h1>
          <p className="mt-4 max-w-2xl text-lg text-ink-600">Pick a product, then set its size, stock, finish and quantity. Pricing is calculated live by our engine - no price tables, no quote forms.</p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <label className="relative w-full sm:max-w-sm">
              <span className="sr-only">Search products</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <input
                type="search"
                enterKeyHint="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search stickers, bibs, plaques…"
                className="h-11 w-full rounded-lg border border-input bg-card pl-9 pr-10 text-sm outline-none transition-[border-color] hover:border-ink-300 focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:appearance-none"
              />
              {q && (
                <button type="button" onClick={() => setQ('')} className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-ink-400 hover:text-ink" aria-label="Clear search">
                  <X className="h-4 w-4" />
                </button>
              )}
            </label>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filter by division">
              {[{ slug: 'all', name: 'All' }, ...divisions].map((d) => (
                <button
                  key={d.slug}
                  type="button"
                  aria-pressed={division === d.slug}
                  onClick={() => setDivision(d.slug)}
                  className={cn(
                    'inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-sm font-medium transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:px-3.5',
                    division === d.slug ? 'border-ink bg-ink text-paper' : 'border-ink/15 bg-card text-ink-600 hover:border-ink/40',
                  )}
                >
                  {d.name}
                </button>
              ))}
            </div>
          </div>
        </div>
        <Ruler />
      </section>

      <div className="container py-12">
        {error ? (
          <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />
        ) : isLoading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <EmptyState
            title="No products match"
            description={q.trim() ? `Nothing matches “${q.trim()}”${division !== 'all' ? ' in this division' : ''}. Try a broader word, or browse everything.` : 'Try a different search or division.'}
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setQ('');
                  setDivision('all');
                }}
              >
                Reset filters
              </Button>
            }
          />
        ) : (
          <div className="space-y-16">
            {groups.map((g) => (
              <section key={g.slug} aria-labelledby={`div-${g.slug}`}>
                <Reveal className="mb-6 flex flex-col gap-2 border-b border-ink/10 pb-4 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-copper-700">{g.code}</span>
                    <h2 id={`div-${g.slug}`} className="font-display text-2xl font-bold text-ink sm:text-3xl">
                      {g.name}
                    </h2>
                    <p className="mt-1 max-w-xl text-sm text-ink-600">{g.tagline}</p>
                  </div>
                  <Link to={`/products/${g.slug}`} className="flex shrink-0 items-center gap-1 text-sm font-semibold text-copper-700 hover:underline">
                    Division page <ArrowRight className="h-4 w-4" />
                  </Link>
                </Reveal>
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {g.items.map((p, i) => (
                    <ProductCard key={p._id} product={p} index={i} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
