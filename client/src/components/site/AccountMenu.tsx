import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LayoutDashboard, LogOut, ShieldCheck, User as UserIcon, Package, FileCheck2 } from 'lucide-react';
import { toast } from 'sonner';
import { post } from '@/services/api';
import { useAuth } from '@/store/auth';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/misc';

/** Revokes the refresh cookie server-side, then drops the in-memory session and cached private data. */
export function useLogout() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  return async () => {
    try {
      await post('/auth/logout');
    } catch {
      // the local session is cleared regardless; the cookie expires on its own
    }
    useAuth.getState().clear();
    qc.clear();
    toast.success('Signed out');
    navigate('/');
  };
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

export function AccountMenu() {
  const user = useAuth((s) => s.user);
  const ready = useAuth((s) => s.ready);
  const logout = useLogout();

  if (!user) {
    return (
      <div className="hidden items-center gap-1 sm:flex">
        <Button asChild variant="ghost" size="sm" className="h-9" disabled={!ready}>
          <Link to="/login">Sign in</Link>
        </Button>
        <Button asChild size="sm" className="h-9">
          <Link to="/register">Create account</Link>
        </Button>
      </div>
    );
  }

  const isAdmin = user.role === 'admin';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="flex h-9 items-center gap-2 rounded-full border border-ink/10 bg-card pl-1 pr-3 text-sm font-medium transition hover:border-ink/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Account menu for ${user.name}`}
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-ink font-mono text-[11px] font-semibold text-paper">{initials(user.name) || <UserIcon className="h-3.5 w-3.5" />}</span>
          <span className="hidden max-w-[8rem] truncate md:inline">{user.name.split(' ')[0]}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <div className="truncate font-medium text-ink">{user.name}</div>
          <div className="truncate">{user.email}</div>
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
            <LayoutDashboard /> Dashboard
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/dashboard/orders">
            <Package /> My orders
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/dashboard/proofs">
            <FileCheck2 /> Proofs
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
