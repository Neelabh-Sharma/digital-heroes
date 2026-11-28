import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/store/auth';
import type { Role } from '@/types/api';
import { PageLoader } from './PageLoader';

/**
 * Client-side route guard (UX only - the API enforces every permission server-side).
 * Waits for the initial silent refresh, then redirects visitors to /login?next=...
 */
export function ProtectedRoute({ children, role }: { children: ReactNode; role?: Role }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <PageLoader />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (role && user.role !== role) return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />;
  return <>{children}</>;
}
