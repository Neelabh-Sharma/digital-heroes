/**
 * Axios client for /api/v1.
 *  - attaches the in-memory JWT access token
 *  - on 401 transparently calls /auth/refresh once (httpOnly cookie) and retries
 *  - unwraps the { success, data } envelope via the helpers below
 */
import axios, { AxiosError, type AxiosRequestConfig } from 'axios';
import type { ApiEnvelope, ApiErrorBody, AuthResponse } from '@/types/api';
import { useAuth } from '@/store/auth';

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '/api/v1';

export const http = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  headers: { 'X-DH-Client': 'web' },
});

http.interceptors.request.use((config) => {
  const token = useAuth.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let refreshing: Promise<string | null> | null = null;

export async function refreshSession(): Promise<string | null> {
  if (!refreshing) {
    refreshing = axios
      .post<ApiEnvelope<AuthResponse>>(`${API_BASE}/auth/refresh`, {}, { withCredentials: true, headers: { 'X-DH-Client': 'web' } })
      .then((r) => {
        useAuth.getState().setSession(r.data.data.user, r.data.data.accessToken);
        return r.data.data.accessToken;
      })
      .catch(() => {
        useAuth.getState().clear();
        return null;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

http.interceptors.response.use(
  (r) => r,
  async (error: AxiosError<ApiErrorBody>) => {
    const original = error.config as AxiosRequestConfig & { _retried?: boolean };
    const url = original?.url ?? '';
    if (error.response?.status === 401 && !original._retried && !url.includes('/auth/')) {
      original._retried = true;
      const token = await refreshSession();
      if (token) {
        original.headers = { ...(original.headers ?? {}), Authorization: `Bearer ${token}` };
        return http(original);
      }
    }
    return Promise.reject(error);
  },
);

/** Human-readable message from any API error. */
export function errorMessage(err: unknown, fallback = 'Something went wrong'): string {
  const e = err as AxiosError<ApiErrorBody>;
  const body = e?.response?.data;
  if (body && body.success === false) {
    const details = Array.isArray(body.error.details) ? body.error.details : [];
    if (details.length && details[0] && typeof details[0] === 'object' && 'message' in details[0]) {
      return `${body.error.message}: ${(details as { path: string; message: string }[]).map((d) => (d.path ? `${d.path} - ${d.message}` : d.message)).join('; ')}`;
    }
    return body.error.message;
  }
  if (e?.message) return e.message;
  return fallback;
}

export function errorCode(err: unknown): string | undefined {
  return (err as AxiosError<ApiErrorBody>)?.response?.data?.error?.code;
}

// Typed helpers that unwrap the envelope.
export async function get<T>(url: string, params?: Record<string, unknown>) {
  const r = await http.get<ApiEnvelope<T>>(url, { params });
  return r.data.data;
}
export async function getPage<T>(url: string, params?: Record<string, unknown>) {
  const r = await http.get<ApiEnvelope<T[]>>(url, { params });
  return { data: r.data.data, meta: r.data.meta! };
}
export async function post<T>(url: string, body?: unknown, config?: AxiosRequestConfig) {
  const r = await http.post<ApiEnvelope<T>>(url, body, config);
  return r.data.data;
}
export async function patch<T>(url: string, body?: unknown) {
  const r = await http.patch<ApiEnvelope<T>>(url, body);
  return r.data.data;
}
export async function put<T>(url: string, body?: unknown) {
  const r = await http.put<ApiEnvelope<T>>(url, body);
  return r.data.data;
}
export async function del<T>(url: string) {
  const r = await http.delete<ApiEnvelope<T>>(url);
  return r.data.data;
}
/** multipart upload with progress */
export async function upload<T>(url: string, form: FormData, onProgress?: (pct: number) => void) {
  const r = await http.post<ApiEnvelope<T>>(url, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (e) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
  });
  return r.data.data;
}
