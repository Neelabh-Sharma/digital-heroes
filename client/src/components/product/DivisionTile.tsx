import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ProductImage } from './ProductCard';

export interface DivisionTileProps {
  slug: string;
  name: string;
  code: string;
  tagline: string;
  image: string;
  spec?: string;
  productCount?: number;
  index?: number;
  className?: string;
}

/** Equal-weight division tile: the home page "product hub" uses six of these as primary navigation. */
export function DivisionTile({ slug, name, code, tagline, image, spec, productCount, index = 0, className }: DivisionTileProps) {
  const reduce = useReducedMotion();
  return (
    <motion.li
      initial={reduce ? false : { opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.5, delay: index * 0.06, ease: [0.22, 1, 0.36, 1] }}
      className={cn('group relative', className)}
    >
      <Link
        to={`/products/${slug}`}
        className="flex h-full flex-col overflow-hidden rounded-xl border border-ink/10 bg-card shadow-card transition-all duration-300 hover:-translate-y-1 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <div className="relative">
          <ProductImage src={image} alt="" className="aspect-[16/11]" imgClassName="transition-transform duration-700 group-hover:scale-[1.04]" />
          <span className="absolute left-3 top-3 rounded bg-paper/90 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-ink backdrop-blur">{code}</span>
          {productCount != null && (
            <span className="absolute right-3 top-3 rounded bg-ink/85 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-paper">
              {productCount} product{productCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
        <div className="flex flex-1 flex-col p-4 sm:p-5">
          <h3 className="font-display text-xl font-bold leading-tight text-ink">{name}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-600">{tagline}</p>
          <div className="mt-auto flex items-center justify-between pt-4">
            {spec ? <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-400">{spec}</span> : <span />}
            <span className="flex items-center gap-1 text-sm font-semibold text-copper-700">
              Explore <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </span>
          </div>
        </div>
      </Link>
    </motion.li>
  );
}
