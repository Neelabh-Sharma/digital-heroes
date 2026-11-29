import { Link, useLocation } from 'react-router-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ArrowRight, LayoutDashboard, LogOut, ShieldCheck, ShoppingBag, X } from 'lucide-react';
import { Logo } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/store/auth';
import { useCart } from '@/store/cart';
import { cn } from '@/lib/utils';
import { useLogout } from './AccountMenu';
import { useNavDivisions } from './useNavDivisions';

/** Slide-in drawer for < lg screens. Radix Dialog gives focus trap, Escape and scroll lock. */
export function MobileNav({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const divisions = useNavDivisions();
  const user = useAuth((s) => s.user);
  const count = useCart((s) => s.lines.length);
  const logout = useLogout();
  const close = () => onOpenChange(false);
  const { pathname, hash } = useLocation();
  const isCurrent = (to: string) => (to.includes('#') ? pathname + hash === to : pathname === to);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink/50 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content className="fixed inset-y-0 right-0 z-50 flex w-[88%] max-w-sm flex-col bg-paper-50 shadow-lift outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right duration-200">
          <div className="flex h-16 items-center justify-between border-b border-ink/10 px-4">
            <Logo />
            <DialogPrimitive.Close className="flex h-10 w-10 items-center justify-center rounded-full border border-ink/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Close menu">
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>
          <DialogPrimitive.Title className="sr-only">Site menu</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Browse divisions, the gallery and your account.</DialogPrimitive.Description>
          <nav className="flex-1 overflow-y-auto px-4 py-5" aria-label="Mobile">
            <div className="eyebrow mb-3">Divisions</div>
            <ul className="grid grid-cols-2 gap-2.5">
              {divisions.map((d) => (
                <li key={d.slug}>
                  <Link
                    to={`/products/${d.slug}`}
                    onClick={close}
                    aria-current={pathname === `/products/${d.slug}` ? 'page' : undefined}
                    className={cn(
                      'block overflow-hidden rounded-lg border bg-card transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      pathname === `/products/${d.slug}` ? 'border-copper ring-1 ring-copper' : 'border-ink/10',
                    )}
                  >
                    <img src={d.image} alt="" className="aspect-[4/3] w-full object-cover" />
                    <span className="block px-2.5 py-2">
                      <span className="block font-mono text-[9.5px] uppercase tracking-[0.14em] text-copper-700">{d.code}</span>
                      <span className="block text-[13px] font-semibold leading-tight text-ink">{d.name}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <ul className="mt-6 divide-y divide-ink/10 border-y border-ink/10">
              {[
                { to: '/', label: 'Home' },
                { to: '/products', label: 'Full catalogue' },
                { to: '/gallery', label: 'Gallery' },
                { to: '/#how-it-works', label: 'How it works' },
              ].map((l) => (
                <li key={l.to}>
                  <Link
                    to={l.to}
                    onClick={close}
                    aria-current={isCurrent(l.to) ? 'page' : undefined}
                    className={cn('flex items-center justify-between py-3.5 font-display font-semibold', isCurrent(l.to) ? 'text-copper-700' : 'text-ink')}
                  >
                    <span className="flex items-center gap-2">
                      {isCurrent(l.to) && <span className="h-1.5 w-1.5 rounded-full bg-copper" aria-hidden />}
                      {l.label}
                    </span>
                    <ArrowRight className="h-4 w-4 text-ink-400" />
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  to="/cart"
                  onClick={close}
                  aria-current={pathname === '/cart' ? 'page' : undefined}
                  className={cn('flex items-center justify-between py-3.5 font-display font-semibold', pathname === '/cart' ? 'text-copper-700' : 'text-ink')}
                >
                  <span className="flex items-center gap-2">
                    <ShoppingBag className="h-4 w-4" /> Cart
                  </span>
                  <span className={cn('rounded-full px-2 py-0.5 font-mono text-xs', count ? 'bg-copper text-paper' : 'text-ink-400')}>
                    {count} item{count === 1 ? '' : 's'}
                  </span>
                </Link>
              </li>
            </ul>
          </nav>
          <div className="border-t border-ink/10 p-4">
            {user ? (
              <div className="space-y-2">
                <div className="mb-3 text-sm">
                  <div className="font-semibold text-ink">{user.name}</div>
                  <div className="text-muted-foreground">{user.email}</div>
                </div>
                {user.role === 'admin' && (
                  <Button asChild variant="dark" className="w-full">
                    <Link to="/admin" onClick={close}>
                      <ShieldCheck /> Admin console
                    </Link>
                  </Button>
                )}
                <Button asChild variant="outline" className="w-full">
                  <Link to="/dashboard" onClick={close}>
                    <LayoutDashboard /> Dashboard
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  className="w-full"
                  onClick={() => {
                    close();
                    void logout();
                  }}
                >
                  <LogOut /> Sign out
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button asChild variant="outline">
                  <Link to="/login" onClick={close}>
                    Sign in
                  </Link>
                </Button>
                <Button asChild>
                  <Link to="/register" onClick={close}>
                    Create account
                  </Link>
                </Button>
              </div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
