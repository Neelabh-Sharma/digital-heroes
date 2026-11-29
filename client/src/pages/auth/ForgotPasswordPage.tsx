import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MailCheck } from 'lucide-react';
import { errorMessage, post } from '@/services/api';
import { AuthShell, FormError } from '@/components/site/AuthShell';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';

const schema = z.object({ email: z.string().trim().email('Enter a valid email') });
type Values = z.infer<typeof schema>;

export default function ForgotPasswordPage() {
  useDocumentTitle('Reset password');
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '' } });

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await post<{ message: string }>('/auth/forgot-password', v);
      setSent(r?.message ?? 'If an account exists for that email, a reset link has been sent.');
    } catch (err) {
      setError(errorMessage(err, 'Could not send the reset email'));
    }
  });

  return (
    <AuthShell eyebrow="Account" title="Forgot your password?" description="Enter your email and we’ll send a link to choose a new one.">
      {sent ? (
        <div className="space-y-4 text-center" role="status">
          <MailCheck className="mx-auto h-8 w-8 text-forest" />
          <p className="text-sm text-ink-700">{sent}</p>
          <p className="text-xs text-ink-400">The link expires after a short time. Check your spam folder if it doesn’t arrive.</p>
          <Button asChild variant="outline" className="w-full">
            <Link to="/login">Back to sign in</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormError message={error} />
          <Field label="Email" htmlFor="email" error={errors.email?.message}>
            <Input id="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} autoFocus aria-invalid={!!errors.email} {...register('email')} />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            Send reset link
          </Button>
          <p className="text-center text-sm">
            <Link to="/login" className="font-semibold text-copper-700 hover:underline">
              Back to sign in
            </Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
