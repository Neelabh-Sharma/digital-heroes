/**
 * App shell shared by /dashboard (light paper sidebar) and /admin (dark ink sidebar).
 * Desktop: collapsible sidebar (state remembered per shell). Mobile: slide-in drawer + optional bottom nav.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Logo } from '@/components/common/PageHeader';
import { Tooltip } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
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

  useEffect(() => setDrawer(false), [location.pathname]);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, collapsed ? '1' : '0');
    } catch {
      /* storage unavailable - not critical */
    }
  }, [collapsed, storageKey]);

  const sidebarTone = dark ? 'bg-ink text-paper border-ink-700 grid-paper-dark' : 'bg-paper-50 border-border';

  return (
    <div className="flex min-h-screen w-full bg-background">
      {/* Desktop sidebar */}
      <aside
        className={cn('sticky top-0 hidden h-screen shrink-0 flex-col border-r transition-[width] duration-200 lg:flex', sidebarTone, collapsed ? 'w-[72px]' : 'w-60')}
        aria-label={`${sectionLabel} navigation`}
      >
        <SidebarBody groups={groups} collapsed={collapsed} dark={dark} sectionLabel={sectionLabel} />
        <div className={cn('border-t p-2', dark ? 'border-ink-700' : 'border-border')}>
          <button
            onClick={() => setCollapsed((c) => !c)}
            className={cn('flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium', dark ? 'text-ink-300 hover:bg-ink-700 hover:text-paper' : 'text-ink-400 hover:bg-muted hover:text-ink', collapsed && 'justify-center px-0')}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            {!collapsed && 'Collapse'}
          </button>
        </div>
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {drawer && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-ink/50 backdrop-blur-[2px] lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} />
            <motion.aside
              className={cn('fixed inset-y-0 left-0 z-50 flex w-[82vw] max-w-[300px] flex-col border-r shadow-lift lg:hidden', sidebarTone)}
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.22 }}
              aria-label={`${sectionLabel} navigation`}
            >
              <button onClick={() => setDrawer(false)} className={cn('absolute right-3 top-3.5 rounded-md p-1.5', dark ? 'hover:bg-ink-700' : 'hover:bg-muted')} aria-label="Close menu">
                <X className="h-4 w-4" />
              </button>
              <SidebarBody groups={groups} collapsed={false} dark={dark} sectionLabel={sectionLabel} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className={cn('sticky top-0 z-30 flex h-14 items-center gap-2 border-b px-3 backdrop-blur sm:px-5', dark ? 'border-ink-700 bg-ink/95 text-paper lg:border-border lg:bg-background/90 lg:text-ink' : 'bg-background/90')}>
          <button onClick={() => setDrawer(true)} className={cn('rounded-lg p-2 lg:hidden', dark ? 'hover:bg-ink-700' : 'hover:bg-muted')} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <Link to={dark ? '/admin' : '/dashboard'} className="lg:hidden">
            <Logo light={dark} className="text-base [&_svg]:h-5 [&_svg]:w-5" />
          </Link>
          <span className="eyebrow hidden lg:inline">{sectionLabel}</span>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <Link to="/" className={cn('hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold sm:inline-flex', dark ? 'text-ink-300 hover:bg-ink-700 lg:text-ink-600 lg:hover:bg-muted' : 'text-ink-600 hover:bg-muted')}>
              <ArrowLeft className="h-3.5 w-3.5" /> Storefront
            </Link>
            <NotificationBell dark={dark} />
            <span className="lg:hidden">
              <UserMenu dark={dark} />
            </span>
            <span className="hidden lg:inline">
              <UserMenu />
            </span>
          </div>
        </header>

        <main className={cn('min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8', bottomNav && 'pb-24 lg:pb-8')}>
          <div className="mx-auto w-full max-w-[1400px]">
            <motion.div key={location.pathname} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
              <Outlet />
            </motion.div>
          </div>
        </main>
      </div>

      {bottomNav && (
        <nav className="fixed inset-x-0 bottom-0 z-30 grid border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" style={{ gridTemplateColumns: `repeat(${bottomNav.length}, minmax(0, 1fr))` }} aria-label="Quick navigation">
          {bottomNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => cn('relative flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium [&_svg]:h-5 [&_svg]:w-5', isActive ? 'text-copper-700' : 'text-ink-400')}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
              {!!item.badge && <span className="absolute right-[22%] top-1 h-2 w-2 rounded-full bg-copper" aria-label={`${item.badge} pending`} />}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}

function SidebarBody({ groups, collapsed, dark, sectionLabel }: { groups: NavGroup[]; collapsed: boolean; dark: boolean; sectionLabel: string }) {
  return (
    <>
      <div className={cn('flex h-14 shrink-0 items-center border-b px-4', dark ? 'border-ink-700' : 'border-border', collapsed && 'justify-center px-0')}>
        <Link to={dark ? '/admin' : '/dashboard'} aria-label="Digital Heroes home">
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
          <div key={gi}>
            {g.label && !collapsed && <div className={cn('mb-1 px-3 font-mono text-[10px] uppercase tracking-[0.16em]', dark ? 'text-ink-300' : 'text-ink-300')}>{g.label}</div>}
            {g.label && collapsed && gi > 0 && <div className={cn('mx-3 mb-2 h-px', dark ? 'bg-ink-700' : 'bg-border')} />}
            <ul className="space-y-0.5">
              {g.items.map((item) => {
                const link = (
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        'relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors [&_svg]:h-[18px] [&_svg]:w-[18px] [&_svg]:shrink-0',
                        collapsed && 'justify-center px-0',
                        dark
                          ? isActive
                            ? 'bg-ink-700 text-paper before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-copper'
                            : 'text-ink-300 hover:bg-ink-800 hover:text-paper'
                          : isActive
                            ? 'bg-card text-ink shadow-sm ring-1 ring-border before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-copper'
                            : 'text-ink-600 hover:bg-muted hover:text-ink',
                      )
                    }
                  >
                    {item.icon}
                    {!collapsed && <span className="truncate">{item.label}</span>}
                    {!!item.badge &&
                      (collapsed ? (
                        <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-copper" />
                      ) : (
                        <span className="ml-auto rounded-full bg-copper px-1.5 py-px font-mono text-[10px] font-semibold text-paper">{item.badge > 99 ? '99+' : item.badge}</span>
                      ))}
                  </NavLink>
                );
                return <li key={item.to}>{collapsed ? <Tooltip content={item.label} side="right">{link}</Tooltip> : link}</li>;
              })}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}
