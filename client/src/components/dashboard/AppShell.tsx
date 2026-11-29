/**
 * App shell shared by /dashboard (light paper sidebar) and /admin (dark ink sidebar).
 * Desktop: collapsible sidebar (state remembered per shell). Mobile: slide-in drawer + optional bottom nav.
 * Includes a skip-to-content link, Escape-to-close drawer with scroll lock, and reduced-motion aware page fades.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Logo } from '@/components/common/PageHeader';
import { Tooltip } from '@/components/ui/misc';
import { cn, pageHidden } from '@/lib/utils';
import { NotificationBell } from './NotificationBell';
import { UserMenu } from './UserMenu';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  badge?: number;
}
export interface NavGroup {
  label?: string;
  items: NavItem[];
}

function readCollapsed(key: string) {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

export function AppShell({
  variant,
  groups,
  bottomNav,
  sectionLabel,
}: {
  variant: 'customer' | 'admin';
  groups: NavGroup[];
  /** up to 5 items for the mobile bottom bar */
  bottomNav?: NavItem[];
  sectionLabel: string;
}) {
  const dark = variant === 'admin';
  const storageKey = `dh-shell-collapsed-${variant}`;
  const [collapsed, setCollapsed] = useState(() => readCollapsed(storageKey));
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const mainRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => setDrawer(false), [location.pathname]);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, collapsed ? '1' : '0');
    } catch {
      /* storage unavailable - not critical */
    }
  }, [collapsed, storageKey]);

  // Drawer: Escape closes, page behind does not scroll, focus returns to the menu button.
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    const trigger = menuButtonRef.current;
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      trigger?.focus({ preventScroll: true });
    };
  }, [drawer]);

  // New page -> start at the top (nested lists keep their own scroll via search params / state).
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  const sidebarTone = dark ? 'bg-ink text-paper border-ink-700 grid-paper-dark' : 'bg-paper-50 border-border';
  const homeHref = dark ? '/admin' : '/dashboard';

  return (
    <div className="flex min-h-screen w-full bg-background">
      <a
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
          mainRef.current?.scrollIntoView();
        }}
        className="sr-only z-[60] rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-paper shadow-lift focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-copper"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside
        className={cn('sticky top-0 hidden h-screen shrink-0 flex-col border-r transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex', sidebarTone, collapsed ? 'w-[72px]' : 'w-60')}
        aria-label={`${sectionLabel} navigation`}
      >
        <SidebarBody groups={groups} collapsed={collapsed} dark={dark} sectionLabel={sectionLabel} homeHref={homeHref} />
        <div className={cn('border-t p-2', dark ? 'border-ink-700' : 'border-border')}>
          <CollapseToggle collapsed={collapsed} dark={dark} onToggle={() => setCollapsed((c) => !c)} />
        </div>
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {drawer && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-ink/50 backdrop-blur-[2px] lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.18 }}
              onClick={() => setDrawer(false)}
              aria-hidden
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              className={cn('fixed inset-y-0 left-0 z-50 flex w-[82vw] max-w-[300px] flex-col border-r pb-[env(safe-area-inset-bottom)] shadow-lift lg:hidden', sidebarTone)}
              initial={reduceMotion ? { opacity: 0 } : { x: '-100%' }}
              animate={reduceMotion ? { opacity: 1 } : { x: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { x: '-100%' }}
              transition={{ type: 'tween', ease: 'easeOut', duration: reduceMotion ? 0 : 0.22 }}
              aria-label={`${sectionLabel} navigation`}
            >
              <button
                onClick={() => setDrawer(false)}
                autoFocus
                className={cn('absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', dark ? 'hover:bg-ink-700' : 'hover:bg-muted')}
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
              <SidebarBody groups={groups} collapsed={false} dark={dark} sectionLabel={sectionLabel} homeHref={homeHref} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className={cn(
            'sticky top-0 z-30 flex h-14 items-center gap-2 border-b px-3 backdrop-blur sm:px-5',
            dark ? 'border-ink-700 bg-ink/95 text-paper lg:border-border lg:bg-background/90 lg:text-ink' : 'bg-background/90',
          )}
        >
          <button
            ref={menuButtonRef}
            onClick={() => setDrawer(true)}
            className={cn('inline-flex h-10 w-10 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden', dark ? 'hover:bg-ink-700' : 'hover:bg-muted')}
            aria-label="Open menu"
            aria-expanded={drawer}
          >
            <Menu className="h-5 w-5" />
          </button>
          <Link to={homeHref} className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden" aria-label={`${sectionLabel} home`}>
            <Logo light={dark} className="text-base [&_svg]:h-5 [&_svg]:w-5" />
          </Link>
          <span className="eyebrow hidden lg:inline">{sectionLabel}</span>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <Link
              to="/"
              className={cn(
                'hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex',
                dark ? 'text-ink-300 hover:bg-ink-700 lg:text-ink-600 lg:hover:bg-muted' : 'text-ink-600 hover:bg-muted',
              )}
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Storefront
            </Link>
            <span className="lg:hidden">
              <NotificationBell dark={dark} />
            </span>
            <span className="hidden lg:inline-flex">
              <NotificationBell />
            </span>
            <span className="lg:hidden">
              <UserMenu dark={dark} />
            </span>
            <span className="hidden lg:inline">
              <UserMenu />
            </span>
          </div>
        </header>

        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className={cn('min-w-0 flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8', bottomNav && 'pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-8')}
        >
          <div className="mx-auto w-full max-w-[1400px]">
            <motion.div
              key={location.pathname}
              initial={reduceMotion || pageHidden() ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              <Outlet />
            </motion.div>
          </div>
        </main>
      </div>

      {bottomNav && <BottomNav items={bottomNav} />}
    </div>
  );
}

function CollapseToggle({ collapsed, dark, onToggle }: { collapsed: boolean; dark: boolean; onToggle: () => void }) {
  const btn = (
    <button
      onClick={onToggle}
      className={cn(
        'flex h-9 w-full items-center gap-2 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        dark ? 'text-ink-300 hover:bg-ink-700 hover:text-paper' : 'text-ink-400 hover:bg-muted hover:text-ink',
        collapsed && 'justify-center px-0',
      )}
      aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      aria-expanded={!collapsed}
    >
      {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
      {!collapsed && 'Collapse'}
    </button>
  );
  return collapsed ? (
    <Tooltip content="Expand sidebar" side="right">
      {btn}
    </Tooltip>
  ) : (
    btn
  );
}

/** Mobile bottom bar: active pill + top indicator, numeric badges, safe-area padding, 56px tap targets. */
function BottomNav({ items }: { items: NavItem[] }) {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 grid border-t bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgba(20,26,38,.25)] backdrop-blur lg:hidden"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      aria-label="Quick navigation"
    >
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          aria-label={item.badge ? `${item.label}, ${item.badge} need attention` : undefined}
          className={({ isActive }) =>
            cn(
              'group relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              isActive ? 'text-copper-700' : 'text-ink-400 hover:text-ink',
            )
          }
        >
          {({ isActive }) => (
            <>
              <span className={cn('absolute inset-x-[28%] top-0 h-0.5 rounded-b-full transition-colors', isActive ? 'bg-copper' : 'bg-transparent')} aria-hidden />
              <span className={cn('relative flex h-7 w-11 items-center justify-center rounded-full transition-colors [&_svg]:h-5 [&_svg]:w-5', isActive && 'bg-copper-100')}>
                {item.icon}
                {!!item.badge && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-copper px-1 font-mono text-[9px] font-semibold leading-none text-paper ring-2 ring-card" aria-hidden>
                    {badgeText(item.badge)}
                  </span>
                )}
              </span>
              <span className={cn('max-w-full truncate', isActive && 'font-semibold')}>{item.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

function SidebarBody({ groups, collapsed, dark, sectionLabel, homeHref }: { groups: NavGroup[]; collapsed: boolean; dark: boolean; sectionLabel: string; homeHref: string }) {
  return (
    <>
      <div className={cn('flex h-14 shrink-0 items-center border-b px-4', dark ? 'border-ink-700' : 'border-border', collapsed && 'justify-center px-0')}>
        <Link to={homeHref} aria-label="Digital Heroes home" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {collapsed ? (
            <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
              <rect x="5" y="5" width="16" height="16" rx="3" fill="#C8642D" />
              <path d="M1 5h3M5 1v3M25 21h-3M21 25v-3M1 21h3M5 25v-3M25 5h-3M21 1v3" stroke={dark ? '#F6F2EA' : '#141A26'} strokeWidth="1.4" />
            </svg>
          ) : (
            <Logo light={dark} />
          )}
        </Link>
      </div>
      {!collapsed && (
        <div className="px-4 pb-1 pt-4">
          <span className={cn('font-mono text-[10px] uppercase tracking-[0.2em]', dark ? 'text-copper-500' : 'text-copper-700')}>{sectionLabel}</span>
        </div>
      )}
      <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3">
        {groups.map((g, gi) => (
          <div key={gi} role="group" aria-label={g.label}>
            {g.label && !collapsed && <div className={cn('mb-1 px-3 font-mono text-[10px] uppercase tracking-[0.16em]', dark ? 'text-ink-300' : 'text-ink-400')}>{g.label}</div>}
            {g.label && collapsed && gi > 0 && <div className={cn('mx-3 mb-2 h-px', dark ? 'bg-ink-700' : 'bg-border')} />}
            <ul className="space-y-0.5">
              {g.items.map((item) => {
                const link = (
                  <NavLink
                    to={item.to}
                    end={item.end}
                    aria-label={collapsed ? (item.badge ? `${item.label}, ${item.badge} need attention` : item.label) : undefined}
                    className={({ isActive }) =>
                      cn(
                        'relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:h-[18px] [&_svg]:w-[18px] [&_svg]:shrink-0',
                        collapsed && 'justify-center px-0',
                        dark
                          ? isActive
                            ? 'bg-ink-700 text-paper before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-copper'
                            : 'text-ink-300 hover:bg-ink-800 hover:text-paper'
                          : isActive
                            ? 'bg-card text-ink shadow-sm ring-1 ring-border before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-copper [&_svg]:text-copper-700'
                            : 'text-ink-600 hover:bg-muted hover:text-ink',
                      )
                    }
                  >
                    {item.icon}
                    {!collapsed && <span className="truncate">{item.label}</span>}
                    {!!item.badge &&
                      (collapsed ? (
                        <span className={cn('absolute right-2.5 top-2 h-2 w-2 rounded-full bg-copper ring-2', dark ? 'ring-ink' : 'ring-paper-50')} aria-hidden />
                      ) : (
                        <span className="ml-auto rounded-full bg-copper px-1.5 py-px font-mono text-[10px] font-semibold text-paper" aria-label={`${item.badge} need attention`}>
                          {badgeText(item.badge)}
                        </span>
                      ))}
                  </NavLink>
                );
                return <li key={item.to}>{collapsed ? <Tooltip content={item.badge ? `${item.label} · ${badgeText(item.badge)}` : item.label} side="right">{link}</Tooltip> : link}</li>;
              })}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}
