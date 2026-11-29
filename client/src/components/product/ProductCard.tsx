import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, ImageOff, Layers, PenTool, Upload } from 'lucide-react';
import type { Product } from '@/types/api';
import { productImage } from '@/hooks/useCatalog';
import { Skeleton } from '@/components/ui/card';
import { cn, formatMoney } from '@/lib/utils';

/** Image with a graceful placeholder when an asset is missing. */
export function ProductImage({ src, alt, className, imgClassName }: { src: string; alt: string; className?: string; imgClassName?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn('relative overflow-hidden bg-paper-200', className)}>
      {failed ? (
        <div className="grid-paper flex h-full w-full items-center justify-center text-ink-300">
          <ImageOff className="h-6 w-6" aria-hidden />
          <span className="sr-only">{alt}</span>
        </div>
      ) : (
        <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} className={cn('h-full w-full object-cover', imgClassName)} />
      )}
    </div>
  );
}

export function ProductCard({ product, index = 0, className }: { product: Product; index?: number; className?: string }) {
  const reduce = useReducedMotion();
  const { dimensions: d } = product;
  return (
    <motion.article
      initial={reduce ? false : { opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.45, delay: Math.min(index, 6) * 0.05 }}
      whileHover={reduce ? undefined : { y: -4 }}
      className={cn('group relative flex flex-col overflow-hidden rounded-xl border border-ink/10 bg-card shadow-card transition-shadow hover:shadow-lift', className)}
    >
      <ProductImage src={productImage(product)} alt={product.name} className="aspect-[4/3]" imgClassName="transition-transform duration-500 group-hover:scale-[1.03]" />
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-copper-700">{product.category?.name}</span>
          <span className="font-mono text-[10px] uppercase tracking-wider text-ink-400">{product.leadTimeDays}d lead</span>
        </div>
        <h3 className="mt-1.5 font-display text-lg font-semibold leading-snug text-ink">
          <Link to={`/p/${product.slug}`} className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring">
            {product.name}
          </Link>
        </h3>
        {product.summary && <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-ink-600">{product.summary}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Tag>
            {d.minWidthMm}–{d.maxWidthMm} mm
          </Tag>
          {product.supportsDesigner && (
            <Tag>
              <PenTool className="h-3 w-3" /> Designer
            </Tag>
          )}
          {product.supportsUpload && (
            <Tag>
              <Upload className="h-3 w-3" /> Upload
            </Tag>
          )}
          {product.supportsVariableData && (
            <Tag accent>
              <Layers className="h-3 w-3" /> CSV merge
            </Tag>
          )}
        </div>
        <div className="mt-auto pt-4">
        <div className="flex items-end justify-between border-t border-dashed border-ink/15 pt-3.5">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-ink-400">From · incl. GST</div>
            <div className="font-display text-lg font-bold text-ink tabular-nums">{product.fromPrice != null ? formatMoney(product.fromPrice) : 'Configure'}</div>
          </div>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-paper transition-colors group-hover:bg-copper" aria-hidden>
            <ArrowUpRight className="h-4 w-4" />
          </span>
        </div>
        </div>
      </div>
    </motion.article>
  );
}

function Tag({ children, accent }: { children: ReactNode; accent?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide', accent ? 'bg-forest-100 text-forest' : 'bg-paper-200 text-ink-600')}>
      {children}
    </span>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border border-ink/10 bg-card">
      <Skeleton className="aspect-[4/3] rounded-none" />
      <div className="space-y-2.5 p-5">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-8 w-28" />
      </div>
    </div>
  );
}
