import { Link, useParams } from 'react-router-dom';
import { ArrowRight, ChevronRight, FileCheck2, PenTool, Truck } from 'lucide-react';
import { useCategories, useDivisionProducts, categoryImage } from '@/hooks/useCatalog';
import { ProductCard, ProductCardSkeleton, ProductImage } from '@/components/product/ProductCard';
import { CropFrame, RegistrationMark, SpecLabel } from '@/components/site/Decor';
import { DIVISIONS, divisionMeta } from '@/components/site/divisions';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { EmptyState, ErrorState } from '@/components/common/PageHeader';
import { Skeleton } from '@/components/ui/card';
import { errorMessage } from '@/services/api';
import NotFoundPage from './NotFoundPage';

export default function DivisionPage() {
  const { categorySlug } = useParams();
  const cats = useCategories();
  const products = useDivisionProducts(categorySlug);
  const category = cats.data?.find((c) => c.slug === categorySlug);
  const meta = divisionMeta(categorySlug);
  useDocumentTitle(category?.name ?? meta?.name);

  // Unknown slug: only decide once categories have loaded (or fall back to the static list on error).
  if (cats.data && !category) return <NotFoundPage />;
  if (cats.isError && !meta) return <NotFoundPage />;

  const name = category?.name ?? meta?.name;
  const tagline = category?.tagline || meta?.tagline;
  const others = (cats.data?.map((c) => ({ slug: c.slug, name: c.name })) ?? DIVISIONS).filter((d) => d.slug !== categorySlug);

  return (
    <div>
      <section className="grid-paper-dark relative overflow-hidden bg-ink text-paper">
        <div className="container grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-[1fr_1fr]">
          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.12em] text-paper/50">
              <Link to="/products" className="hover:text-paper">
                Catalogue
              </Link>
              <ChevronRight className="h-3 w-3" aria-hidden />
              <span aria-current="page" className="text-paper">
                {name ?? '…'}
              </span>
            </nav>
            <SpecLabel dark k={meta?.code ?? 'DIV'} v={meta?.spec} />
            {name ? <h1 className="mt-3 font-display text-4xl font-bold leading-[1.05] sm:text-6xl">{name}</h1> : <Skeleton className="mt-3 h-14 w-2/3 bg-paper/10" />}
            {tagline && <p className="mt-4 max-w-xl text-lg leading-relaxed text-paper/70">{tagline}</p>}
            {category?.description && <p className="mt-3 max-w-xl text-sm leading-relaxed text-paper/55">{category.description}</p>}
            <ul className="mt-8 grid max-w-lg grid-cols-3 gap-3 text-xs text-paper/70">
              <li className="flex flex-col gap-1.5 border-l border-copper/60 pl-3">
                <PenTool className="h-4 w-4 text-copper-500" /> Design or upload
              </li>
              <li className="flex flex-col gap-1.5 border-l border-copper/60 pl-3">
                <FileCheck2 className="h-4 w-4 text-copper-500" /> Approve a proof
              </li>
              <li className="flex flex-col gap-1.5 border-l border-copper/60 pl-3">
                <Truck className="h-4 w-4 text-copper-500" /> Produced & dispatched
              </li>
            </ul>
          </div>
          <CropFrame tone="paper" className="m-3">
            <div className="overflow-hidden rounded-xl border border-paper/10 shadow-lift">
              <ProductImage src={categoryImage(category ?? { slug: categorySlug ?? '' })} alt={name ?? ''} className="aspect-[16/11]" />
            </div>
          </CropFrame>
        </div>
        <RegistrationMark className="absolute right-6 top-6 hidden text-paper/25 sm:block" size={24} />
      </section>

      <section className="container py-12 sm:py-16">
        <div className="mb-6 flex items-end justify-between">
          <h2 className="font-display text-2xl font-bold text-ink">Products</h2>
          {products.data && <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-400">{products.data.length} configurable</span>}
        </div>
        {products.error ? (
          <ErrorState message={errorMessage(products.error)} onRetry={() => products.refetch()} />
        ) : products.isLoading ? (
          <div className="grid gap-5 sm:grid-cols-2">
            <ProductCardSkeleton />
            <ProductCardSkeleton />
          </div>
        ) : products.data?.length ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {products.data.map((p, i) => (
              <ProductCard key={p._id} product={p} index={i} />
            ))}
          </div>
        ) : (
          <EmptyState title="No products in this division yet" description="Check back soon, or browse the full catalogue." />
        )}
      </section>

      <section className="container">
        <div className="rounded-xl border border-ink/10 bg-paper-50 p-5 sm:p-6">
          <div className="eyebrow mb-3">Other divisions</div>
          <div className="flex flex-wrap gap-2">
            {others.map((d) => (
              <Link key={d.slug} to={`/products/${d.slug}`} className="group flex items-center gap-1.5 rounded-full border border-ink/15 bg-card px-3.5 py-1.5 text-sm font-medium text-ink-700 hover:border-ink/40">
                {d.name} <ArrowRight className="h-3.5 w-3.5 text-ink-400 transition-transform group-hover:translate-x-0.5" />
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
