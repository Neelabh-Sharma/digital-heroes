/**
 * Auth state. The access token lives ONLY in memory (never localStorage) to limit XSS impact;
 * the session survives reloads through the httpOnly refresh cookie (see services/api.ts).
 */
import { create } from 'zustand';
import type { User } from '@/types/api';

interface AuthState {
  user: User | null;
  accessToken: string | null;
  /** true once the initial silent refresh attempt has finished */
  ready: boolean;
  setSession: (user: User, token: string) => void;
  setUser: (user: User) => void;
  setToken: (token: string) => void;
  clear: () => void;
  markReady: () => void;
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  ready: false,
  setSession: (user, accessToken) => set({ user, accessToken }),
  setUser: (user) => set({ user }),
  setToken: (accessToken) => set({ accessToken }),
  clear: () => set({ user: null, accessToken: null }),
  markReady: () => set({ ready: true }),
}));

export const useIsAdmin = () => useAuth((s) => s.user?.role === 'admin');
