import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import type { AuthResponse, User } from '@/types/api';
import { errorMessage, post } from '@/services/api';
import { useAuth } from '@/store/auth';
import { AuthShell, FormError, safeNext } from '@/components/site/AuthShell';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});
type Values = z.infer<typeof schema>;

const DEMO = [
  { role: 'Admin', email: 'admin@digitalheroes.demo', password: 'Admin@12345' },
  { role: 'Customer', email: 'customer@digitalheroes.demo', password: 'Customer@12345' },
];

export const homeFor = (u: User) => (u.role === 'admin' ? '/admin' : '/dashboard');

export default function LoginPage() {
  useDocumentTitle('Sign in');
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  // Already signed in (e.g. session restored): continue straight on.
  useEffect(() => {
    if (user) navigate(next ?? homeFor(user), { replace: true });
  }, [user, next, navigate]);

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await post<AuthResponse>('/auth/login', v);
      useAuth.getState().setSession(r.user, r.accessToken);
      navigate(next ?? homeFor(r.user), { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Sign in failed'));
    }
  });

  const demoPanel = (
    <div className="rounded-xl border border-paper/15 bg-paper/5 p-4">
      <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.16em] text-copper-500">
        <KeyRound className="h-3.5 w-3.5" /> Demo accounts
      </div>
      <ul className="mt-3 space-y-2">
        {DEMO.map((d) => (
          <li key={d.email}>
            <button
              type="button"
              onClick={() => {
                setValue('email', d.email, { shouldValidate: true });
                setValue('password', d.password, { shouldValidate: true });
              }}
              className="w-full rounded-lg border border-paper/10 px-3 py-2 text-left transition hover:border-paper/30 hover:bg-paper/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="block text-sm font-semibold">{d.role}</span>
              <span className="block font-mono text-[11px] text-paper/60">
                {d.email} / {d.password}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <AuthShell eyebrow="Account" title="Sign in" description={next ? 'Sign in to continue where you left off.' : 'Welcome back to the studio.'} aside={demoPanel}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={error} />
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message}>
          <div className="relative">
            <Input id="password" type={show ? 'text' : 'password'} autoComplete="current-password" aria-invalid={!!errors.password} className="pr-10" {...register('password')} />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-400 hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'}>
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm font-medium text-copper-700 hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          Sign in
        </Button>
        <p className="text-center text-sm text-ink-600">
          New here?{' '}
          <Link to={`/register${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-copper-700 hover:underline">
            Create an account
          </Link>
        </p>
      </form>
      {/* Demo hint for small screens (the brand panel is hidden below lg) */}
      <div className="mt-6 rounded-lg border border-dashed border-ink/20 bg-paper-50 p-3 lg:hidden">
        <div className="eyebrow mb-2 flex items-center gap-1.5">
          <KeyRound className="h-3 w-3" /> Demo accounts
        </div>
        {DEMO.map((d) => (
          <button
            key={d.email}
            type="button"
            onClick={() => {
              setValue('email', d.email, { shouldValidate: true });
              setValue('password', d.password, { shouldValidate: true });
            }}
            className="block w-full rounded px-1 py-1 text-left font-mono text-[11px] text-ink-600 hover:bg-muted"
          >
            <strong className="text-ink">{d.role}:</strong> {d.email} / {d.password}
          </button>
        ))}
      </div>
    </AuthShell>
  );
}
