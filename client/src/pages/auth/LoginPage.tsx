import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { KeyRound, ShieldCheck, User as UserIcon } from 'lucide-react';
import type { AuthResponse, User } from '@/types/api';
import { errorMessage, post } from '@/services/api';
import { useAuth } from '@/store/auth';
import { AuthShell, FormError, safeNext } from '@/components/site/AuthShell';
import { PasswordInput } from '@/components/site/PasswordInput';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});
type Values = z.infer<typeof schema>;

const DEMO = [
  { role: 'customer', email: 'customer@digitalheroes.demo', password: 'Customer@12345', icon: UserIcon },
  { role: 'admin', email: 'admin@digitalheroes.demo', password: 'Admin@12345', icon: ShieldCheck },
] as const;

export const homeFor = (u: User) => (u.role === 'admin' ? '/admin' : '/dashboard');

export default function LoginPage() {
  useDocumentTitle('Sign in');
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const [error, setError] = useState<string | null>(null);
  const [filled, setFilled] = useState<string | null>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const fillDemo = (d: (typeof DEMO)[number]) => {
    setError(null);
    setValue('email', d.email, { shouldValidate: true, shouldDirty: true });
    setValue('password', d.password, { shouldValidate: true, shouldDirty: true });
    setFilled(d.role);
    // one more tap (or Enter) signs in
    submitRef.current?.focus();
  };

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

  return (
    <AuthShell eyebrow="Account" title="Sign in" description={next ? 'Sign in to continue where you left off.' : 'Welcome back to the studio.'}>
      <div className="mb-5 rounded-lg border border-dashed border-copper/40 bg-copper-100/40 p-3">
        <div className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.16em] text-copper-700">
          <KeyRound className="h-3.5 w-3.5" aria-hidden /> Exploring the demo?
        </div>
        <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
          {DEMO.map((d) => (
            <Button key={d.role} type="button" variant="outline" className="h-10 bg-card" onClick={() => fillDemo(d)} aria-pressed={filled === d.role}>
              <d.icon /> Use demo {d.role}
            </Button>
          ))}
        </div>
        <p className="mt-2 text-xs text-ink-600" aria-live="polite">
          {filled ? (
            <>
              Demo {filled} filled in - press <strong>Sign in</strong>.
            </>
          ) : (
            'Fills the form with a seeded account so you can look around.'
          )}
        </p>
      </div>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={error} />
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus aria-invalid={!!errors.email} {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message}>
          <PasswordInput id="password" autoComplete="current-password" aria-invalid={!!errors.password} {...register('password')} />
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm font-medium text-copper-700 hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button ref={submitRef} type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
        <p className="text-center text-sm text-ink-600">
          New here?{' '}
          <Link to={`/register${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-copper-700 hover:underline">
            Create an account
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
