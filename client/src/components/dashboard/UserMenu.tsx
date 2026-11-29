import { useNavigate, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Settings, Store, User as UserIcon, LayoutDashboard, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/misc';
import { post } from '@/services/api';
import { useAuth } from '@/store/auth';
import { cn } from '@/lib/utils';

export function initials(name?: string) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Ends the server session (revokes refresh cookie), clears in-memory auth and cached data. */
export function useLogout() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    try {
      await post('/auth/logout');
    } catch {
      // Even if the network call fails we still drop the local session.
    }
    useAuth.getState().clear();
    qc.clear();
    toast.success('Signed out');
    navigate('/', { replace: true });
  };
}

export function UserMenu({ dark }: { dark?: boolean }) {
  const user = useAuth((s) => s.user);
  const logout = useLogout();
  const isAdmin = user?.role === 'admin';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={cn(
            'flex items-center gap-2 rounded-lg p-1 pr-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            dark ? 'hover:bg-ink-700' : 'hover:bg-muted',
          )}
          aria-label="Account menu"
        >
          <span className={cn('flex h-8 w-8 items-center justify-center rounded-md font-mono text-xs font-semibold', isAdmin ? 'bg-copper text-paper' : 'bg-ink text-paper')}>{initials(user?.name)}</span>
          <span className="hidden max-w-[10rem] truncate text-left text-sm font-medium md:block">{user?.name}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate text-sm font-semibold text-ink">{user?.name}</span>
          <span className="block truncate">{user?.email}</span>
          {isAdmin && <span className="mt-1 inline-block rounded bg-copper-100 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-copper-700">Administrator</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {isAdmin && (
          <DropdownMenuItem asChild>
            <Link to="/admin">
              <ShieldCheck /> Admin console
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link to="/dashboard">
            <LayoutDashboard /> My dashboard
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/dashboard/profile">
            <UserIcon /> Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/dashboard/settings">
            <Settings /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/">
            <Store /> Storefront
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()} className="text-red-700 focus:bg-red-50">
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
