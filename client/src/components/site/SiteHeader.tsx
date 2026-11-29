import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ChevronDown, Menu, ShoppingBag } from 'lucide-react';
import { Logo } from '@/components/common/PageHeader';
import { useCart } from '@/store/cart';
import { cn } from '@/lib/utils';
import { AccountMenu } from './AccountMenu';
import { MobileNav } from './MobileNav';
import { useNavDivisions } from './useNavDivisions';

/** Nav item with a copper underline that marks the current section (colour is not the only signal). */
const navLink = ({ isActive }: { isActive: boolean }) =>
  cn(
    'relative rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-ink/[0.04] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    "after:pointer-events-none after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:origin-left after:rounded-full after:bg-copper after:transition-transform after:duration-200 after:content-['']",
    isActive ? 'text-ink after:scale-x-100' : 'text-ink-600 after:scale-x-0',
  );

export function CartButton() {
  const count = useCart((s) => s.lines.length);
  const active = useLocation().pathname === '/cart';
  const reduce = useReducedMotion();
  return (
    <Link
      to="/cart"
      className={cn(
        'relative flex h-10 w-10 items-center justify-center rounded-full border bg-card transition hover:border-ink/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active ? 'border-ink/40' : 'border-ink/10',
      )}
      aria-current={active ? 'page' : undefined}
      aria-label={count ? `Cart, ${count} item${count === 1 ? '' : 's'}` : 'Cart, empty'}
    >
      <ShoppingBag className="h-4 w-4" />
      <AnimatePresence>
        {count > 0 && (
          <motion.span
            key={count}
            initial={reduce ? false : { scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.4, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 500, damping: 24 }}
            aria-hidden
            className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-copper px-1 font-mono text-[10px] font-semibold text-paper ring-2 ring-background"
          >
            {count}
          </motion.span>
        )}
      </AnimatePresence>
    </Link>
  );
}

function MegaNav({ open, onClose }: { open: boolean; onClose: () => void }) {
  const divisions = useNavDivisions();
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          id="mega-nav"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.16 }}
          className="absolute inset-x-0 top-full border-b border-ink/10 bg-paper-50 shadow-lift"
        >
          <div className="container grid gap-8 py-8 lg:grid-cols-[1fr_260px]">
            <ul className="grid grid-cols-3 gap-x-6 gap-y-7">
              {divisions.map((d) => (
                <li key={d.slug} className="group">
                  <Link to={`/products/${d.slug}`} onClick={onClose} className="flex items-start gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="h-14 w-14 shrink-0 overflow-hidden rounded-md border border-ink/10 bg-paper-200">
                      <img src={d.image} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-mono text-[10px] uppercase tracking-[0.16em] text-copper-700">{d.code}</span>
                      <span className="block font-display font-semibold text-ink group-hover:text-copper-700">{d.name}</span>
                    </span>
                  </Link>
                  {d.products.length > 0 && (
                    <ul className="ml-[68px] mt-1.5 space-y-1">
                      {d.products.map((p) => (
                        <li key={p.slug}>
                          <Link to={`/p/${p.slug}`} onClick={onClose} className="text-sm text-ink-600 hover:text-ink hover:underline underline-offset-4">
                            {p.name}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
            <div className="grid-paper-dark flex flex-col justify-between rounded-xl bg-ink p-5 text-paper">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-paper/50">Every job, proofed</div>
                <p className="mt-2 font-display text-lg font-semibold leading-snug">Nothing goes to press until you approve the proof.</p>
              </div>
              <div className="mt-6 space-y-2">
                <Link to="/products" onClick={onClose} className="flex items-center justify-between rounded-lg bg-copper px-3 py-2.5 text-sm font-semibold hover:bg-copper-700">
                  Browse the full catalogue <ArrowRight className="h-4 w-4" />
                </Link>
                <Link to="/gallery" onClick={onClose} className="flex items-center justify-between rounded-lg border border-paper/20 px-3 py-2.5 text-sm font-semibold hover:bg-paper/10">
                  See recent work <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function SiteHeader() {
  const [megaOpen, setMegaOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();
  const headerRef = useRef<HTMLElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    setMegaOpen(false);
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!megaOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMegaOpen(false);
    const onClick = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) setMegaOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [megaOpen]);

  // /products (exact) is the Catalogue tab; divisions and product pages belong to Products.
  const productsActive = location.pathname.startsWith('/products/') || location.pathname.startsWith('/p/');

  return (
    <header
      ref={headerRef}
      className={cn('sticky top-0 z-40 border-b transition-[background-color,border-color,box-shadow] duration-200', scrolled || megaOpen ? 'border-ink/10 bg-paper/90 shadow-[0_6px_20px_-14px_rgba(20,26,38,.35)] backdrop-blur-md' : 'border-transparent bg-background')}
      onMouseLeave={() => {
        closeTimer.current = setTimeout(() => setMegaOpen(false), 180);
      }}
      onMouseEnter={() => clearTimeout(closeTimer.current)}
    >
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-paper">
        Skip to content
      </a>
      <div className="container flex h-16 items-center gap-4">
        <Link to="/" className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Digital Heroes home">
          <Logo />
        </Link>

        <nav className="ml-6 hidden items-center gap-1 lg:flex" aria-label="Primary">
          <button
            type="button"
            className={cn(navLink({ isActive: productsActive || megaOpen }), 'flex items-center gap-1')}
            aria-expanded={megaOpen}
            aria-controls="mega-nav"
            onClick={() => setMegaOpen((o) => !o)}
            onMouseEnter={() => setMegaOpen(true)}
          >
            Products
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', megaOpen && 'rotate-180')} />
          </button>
          <NavLink to="/products" end className={navLink} onMouseEnter={() => setMegaOpen(false)}>
            Catalogue
          </NavLink>
          <NavLink to="/gallery" className={navLink} onMouseEnter={() => setMegaOpen(false)}>
            Gallery
          </NavLink>
          <Link
            to={{ pathname: '/', hash: '#how-it-works' }}
            className={navLink({ isActive: location.pathname === '/' && location.hash === '#how-it-works' })}
            onMouseEnter={() => setMegaOpen(false)}
          >
            How it works
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <span className="mr-2 hidden items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-400 xl:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-forest" aria-hidden /> Studio open · proofs within 1 working day
          </span>
          <CartButton />
          <AccountMenu />
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-ink/10 bg-card transition hover:border-ink/25 lg:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Open menu"
            aria-haspopup="dialog"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="hidden lg:block">
        <MegaNav open={megaOpen} onClose={() => setMegaOpen(false)} />
      </div>
      <MobileNav open={mobileOpen} onOpenChange={setMobileOpen} />
    </header>
  );
}
