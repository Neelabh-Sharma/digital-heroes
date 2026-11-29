/**
 * "Boutique industrial" visual vocabulary shared by the public pages:
 * registration marks, crop-mark frames, mono spec labels and scroll reveals.
 */
import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';

/** Printer's registration target. */
export function RegistrationMark({ className, size = 28 }: { className?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" className={cn('text-ink', className)}>
      <circle cx="14" cy="14" r="7" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="14" cy="14" r="3" fill="currentColor" />
      <path d="M14 0v28M0 14h28" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

/** Four L-shaped crop marks around the children (sits outside the box). */
export function CropFrame({ children, className, tone = 'copper' }: { children: ReactNode; className?: string; tone?: 'copper' | 'ink' | 'paper' }) {
  const color = tone === 'copper' ? 'border-copper' : tone === 'ink' ? 'border-ink' : 'border-paper/70';
  const base = cn('pointer-events-none absolute h-4 w-4', color);
  return (
    <div className={cn('relative', className)}>
      <span aria-hidden className={cn(base, '-left-2.5 -top-2.5 border-l-[1.5px] border-t-[1.5px]')} />
      <span aria-hidden className={cn(base, '-right-2.5 -top-2.5 border-r-[1.5px] border-t-[1.5px]')} />
      <span aria-hidden className={cn(base, '-bottom-2.5 -left-2.5 border-b-[1.5px] border-l-[1.5px]')} />
      <span aria-hidden className={cn(base, '-bottom-2.5 -right-2.5 border-b-[1.5px] border-r-[1.5px]')} />
      {children}
    </div>
  );
}

/** Small mono key/value label, e.g. `W 90 mm`. */
export function SpecLabel({ k, v, className, dark }: { k: string; v?: ReactNode; className?: string; dark?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em]', dark ? 'text-paper/60' : 'text-ink-400', className)}>
      <span>{k}</span>
      {v != null && <span className={dark ? 'text-paper' : 'text-ink'}>{v}</span>}
    </span>
  );
}

/** Fade + rise on first scroll into view; disabled for reduced-motion users. */
export function Reveal({ children, className, delay = 0, as = 'div' }: { children: ReactNode; className?: string; delay?: number; as?: 'div' | 'li' | 'section' }) {
  const reduce = useReducedMotion();
  const Comp = as === 'li' ? motion.li : as === 'section' ? motion.section : motion.div;
  return (
    <Comp
      className={className}
      initial={reduce ? false : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay }}
    >
      {children}
    </Comp>
  );
}

export function SectionHeading({ eyebrow, title, description, className, dark, align = 'left' }: { eyebrow: string; title: ReactNode; description?: ReactNode; className?: string; dark?: boolean; align?: 'left' | 'center' }) {
  return (
    <div className={cn('max-w-2xl', align === 'center' && 'mx-auto text-center', className)}>
      <div className={cn('eyebrow mb-3 flex items-center gap-2', align === 'center' && 'justify-center', dark && 'text-paper/55')}>
        <span className="inline-block h-px w-6 bg-copper" aria-hidden />
        {eyebrow}
      </div>
      <h2 className={cn('font-display text-3xl font-bold leading-[1.08] sm:text-4xl', dark ? 'text-paper' : 'text-ink')}>{title}</h2>
      {description && <p className={cn('mt-4 text-base leading-relaxed', dark ? 'text-paper/70' : 'text-ink-600')}>{description}</p>}
    </div>
  );
}

/** A horizontal ruler with mm ticks - used as a section divider. */
export function Ruler({ className, dark }: { className?: string; dark?: boolean }) {
  return (
    <div
      aria-hidden
      className={cn('h-3 w-full', className)}
      style={{
        backgroundImage: `linear-gradient(to right, ${dark ? 'rgba(246,242,234,.35)' : 'rgba(20,26,38,.28)'} 1px, transparent 1px), linear-gradient(to right, ${dark ? 'rgba(246,242,234,.18)' : 'rgba(20,26,38,.14)'} 1px, transparent 1px)`,
        backgroundSize: '60px 100%, 6px 45%',
        backgroundRepeat: 'repeat-x',
        backgroundPosition: 'left bottom',
      }}
    />
  );
}
