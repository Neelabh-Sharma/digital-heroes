/** Account settings: change password (rotates tokens) and email notification preference. */
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { errorMessage, patch, post } from '@/services/api';
import { useAuth } from '@/store/auth';
import type { User } from '@/types/api';
import { Panel } from '@/components/dashboard/ui';

const pwSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z
      .string()
      .min(8, 'At least 8 characters')
      .max(128)
      .regex(/[A-Za-z]/, 'Must contain a letter')
      .regex(/[0-9]/, 'Must contain a number'),
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Choose a different password' });
type PwValues = z.infer<typeof pwSchema>;

export default function SettingsPage() {
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const setToken = useAuth((s) => s.setToken);
  const [emailPref, setEmailPref] = useState(user?.notificationPrefs?.email ?? true);

  const form = useForm<PwValues>({ resolver: zodResolver(pwSchema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' }, mode: 'onTouched' });
  const [showPw, setShowPw] = useState(false);
  const [pwChangedAt, setPwChangedAt] = useState<Date>();
  const errors = form.formState.errors;

  const changePw = useMutation({
    mutationFn: (v: PwValues) => post<{ accessToken: string }>('/auth/change-password', { currentPassword: v.currentPassword, newPassword: v.newPassword }),
    onSuccess: (r) => {
      // Other sessions are revoked server-side; keep this one alive with the fresh token.
      if (r?.accessToken) setToken(r.accessToken);
      form.reset();
      setShowPw(false);
      setPwChangedAt(new Date());
      toast.success('Password changed', { description: 'Other signed-in devices have been signed out.' });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not change password')),
  });

  const prefs = useMutation({
    mutationFn: (email: boolean) => patch<User>('/auth/me', { notificationPrefs: { email } }),
    onSuccess: (u, email) => {
      if (user) setUser({ ...user, ...(u ?? {}), notificationPrefs: { email } });
      toast.success(email ? 'Email notifications on' : 'Email notifications off');
    },
    onError: (e, email) => {
      setEmailPref(!email);
      toast.error(errorMessage(e, 'Could not update preference'));
    },
  });

  return (
    <div className="max-w-3xl">
      <PageHeader eyebrow="Account" title="Settings" description="Security and communication preferences." />
      <div className="space-y-6">
        <Panel title="Notifications">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Email updates</p>
              <p className="text-sm text-muted-foreground">Receive emails when a proof is ready, your order moves stage, or an invoice is issued. In-app notifications are always on.</p>
            </div>
            <Switch
              checked={emailPref}
              disabled={prefs.isPending}
              onCheckedChange={(v) => {
                setEmailPref(v);
                prefs.mutate(v);
              }}
              aria-label="Email notifications"
            />
          </div>
        </Panel>

        <Panel title="Change password" eyebrow="Security">
          <form onSubmit={form.handleSubmit((v) => changePw.mutate(v))} noValidate className="grid gap-4 sm:grid-cols-2">
            <Field label="Current password" htmlFor="currentPassword" error={errors.currentPassword?.message} className="sm:col-span-2">
              <Input id="currentPassword" type={showPw ? 'text' : 'password'} autoComplete="current-password" {...form.register('currentPassword')} aria-invalid={!!errors.currentPassword} />
            </Field>
            <Field label="New password" htmlFor="newPassword" error={errors.newPassword?.message} hint="8+ characters with a letter and a number">
              <Input id="newPassword" type={showPw ? 'text' : 'password'} autoComplete="new-password" {...form.register('newPassword')} aria-invalid={!!errors.newPassword} />
            </Field>
            <Field label="Confirm new password" htmlFor="confirm" error={errors.confirm?.message}>
              <Input id="confirm" type={showPw ? 'text' : 'password'} autoComplete="new-password" {...form.register('confirm')} aria-invalid={!!errors.confirm} />
            </Field>
            <div className="flex flex-wrap items-center justify-end gap-3 sm:col-span-2">
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="mr-auto inline-flex items-center gap-1.5 rounded text-xs font-medium text-ink-600 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-pressed={showPw}
              >
                {showPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} {showPw ? 'Hide passwords' : 'Show passwords'}
              </button>
              {pwChangedAt && !form.formState.isDirty && (
                <span className="inline-flex items-center gap-1 text-xs text-forest" aria-live="polite">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Password updated
                </span>
              )}
              <Button type="submit" loading={changePw.isPending}>
                <KeyRound /> Update password
              </Button>
            </div>
          </form>
        </Panel>
      </div>
    </div>
  );
}
