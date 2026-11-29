import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { AuthResponse } from '@/types/api';
import { errorMessage, post } from '@/services/api';
import { useAuth } from '@/store/auth';
import { AuthShell, FormError, safeNext } from '@/components/site/AuthShell';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { PasswordRules, passwordSchema } from '@/components/site/PasswordRules';
import { PasswordInput } from '@/components/site/PasswordInput';

const schema = z
  .object({
    name: z.string().trim().min(2, 'Enter your name').max(120),
    email: z.string().trim().email('Enter a valid email'),
    company: z.string().trim().max(160).optional(),
    phone: z.string().trim().max(30).optional(),
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
type Values = z.infer<typeof schema>;

export default function RegisterPage() {
  useDocumentTitle('Create account');
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: '', email: '', company: '', phone: '', password: '', confirm: '' } });
  const password = watch('password');

  const onSubmit = handleSubmit(async ({ confirm: _c, company, phone, ...v }) => {
    setError(null);
    try {
      const r = await post<AuthResponse>('/auth/register', { ...v, ...(company ? { company } : {}), ...(phone ? { phone } : {}) });
      useAuth.getState().setSession(r.user, r.accessToken);
      navigate(next ?? '/dashboard', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not create your account'));
    }
  });

  return (
    <AuthShell eyebrow="Account" title="Create your account" description="Free, and only needed when you design, upload or check out.">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={error} />
        <Field label="Full name" htmlFor="name" error={errors.name?.message}>
          <Input id="name" autoComplete="name" autoFocus aria-invalid={!!errors.name} {...register('name')} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} aria-invalid={!!errors.email} {...register('email')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company / club (optional)" htmlFor="company" error={errors.company?.message}>
            <Input id="company" autoComplete="organization" {...register('company')} />
          </Field>
          <Field label="Phone (optional)" htmlFor="phone" error={errors.phone?.message}>
            <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" {...register('phone')} />
          </Field>
        </div>
        <div className="space-y-1.5">
          <Field label="Password" htmlFor="password" error={errors.password?.message}>
            <PasswordInput id="password" autoComplete="new-password" aria-invalid={!!errors.password} aria-describedby={errors.password ? 'password-error pw-rules' : 'pw-rules'} {...register('password')} />
          </Field>
          <div id="pw-rules">
            <PasswordRules value={password ?? ''} />
          </div>
        </div>
        <Field label="Confirm password" htmlFor="confirm" error={errors.confirm?.message}>
          <PasswordInput id="confirm" autoComplete="new-password" aria-invalid={!!errors.confirm} {...register('confirm')} />
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {isSubmitting ? 'Creating your account…' : 'Create account'}
        </Button>
        <p className="text-center text-sm text-ink-600">
          Already have an account?{' '}
          <Link to={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-copper-700 hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
