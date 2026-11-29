import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { errorMessage, post } from '@/services/api';
import { AuthShell, FormError } from '@/components/site/AuthShell';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/input';
import { PasswordRules, passwordSchema } from '@/components/site/PasswordRules';
import { PasswordInput } from '@/components/site/PasswordInput';

const schema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
type Values = z.infer<typeof schema>;

export default function ResetPasswordPage() {
  useDocumentTitle('Choose a new password');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { password: '', confirm: '' } });

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await post<{ message: string }>('/auth/reset-password', { token, password: v.password });
      setDone(r?.message ?? 'Password updated. Please sign in.');
    } catch (err) {
      setError(errorMessage(err, 'This reset link is invalid or has expired'));
    }
  });

  if (!token || token.length < 20) {
    return (
      <AuthShell eyebrow="Account" title="Reset link not valid">
        <div className="space-y-4 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-amber-700" />
          <p className="text-sm text-ink-700">This link is missing its reset token. Request a new one - links can only be used once.</p>
          <Button asChild className="w-full">
            <Link to="/forgot-password">Request a new link</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell eyebrow="Account" title="Choose a new password">
      {done ? (
        <div className="space-y-4 text-center" role="status">
          <CheckCircle2 className="mx-auto h-8 w-8 text-forest" />
          <p className="text-sm text-ink-700">{done}</p>
          <Button asChild className="w-full">
            <Link to="/login">Sign in</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormError message={error} />
          {error && (
            <p className="text-xs text-ink-600">
              <Link to="/forgot-password" className="font-semibold text-copper-700 underline">
                Request a new reset link
              </Link>
            </p>
          )}
          <div className="space-y-1.5">
            <Field label="New password" htmlFor="password" error={errors.password?.message}>
              <PasswordInput id="password" autoComplete="new-password" autoFocus aria-invalid={!!errors.password} {...register('password')} />
            </Field>
            <PasswordRules value={watch('password') ?? ''} />
          </div>
          <Field label="Confirm new password" htmlFor="confirm" error={errors.confirm?.message}>
            <PasswordInput id="confirm" autoComplete="new-password" aria-invalid={!!errors.confirm} {...register('confirm')} />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            Update password
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
