/** Profile: name, phone, company, default delivery address -> PATCH /auth/me. */
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { errorMessage, patch } from '@/services/api';
import { useAuth } from '@/store/auth';
import type { User } from '@/types/api';
import { Panel, Spec } from '@/components/dashboard/ui';
import { cn, formatDate } from '@/lib/utils';

const schema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(120),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[0-9+()\-\s]*$/, 'Digits, spaces, + ( ) - only'),
  company: z.string().trim().max(160),
  address: z.object({
    line1: z.string().trim().max(200),
    line2: z.string().trim().max(200),
    city: z.string().trim().max(100),
    state: z.string().trim().max(100),
    postalCode: z.string().trim().max(20),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === '' || /^[A-Z]{2}$/.test(v), 'Two-letter country code, e.g. IN'),
  }),
});
type FormValues = z.infer<typeof schema>;

function toForm(u: User | null): FormValues {
  return {
    name: u?.name ?? '',
    phone: u?.phone ?? '',
    company: u?.company ?? '',
    address: {
      line1: u?.address?.line1 ?? '',
      line2: u?.address?.line2 ?? '',
      city: u?.address?.city ?? '',
      state: u?.address?.state ?? '',
      postalCode: u?.address?.postalCode ?? '',
      country: u?.address?.country ?? 'IN',
    },
  };
}

export default function ProfilePage() {
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: toForm(user), mode: 'onTouched' });
  const [savedAt, setSavedAt] = useState<Date>();
  const { register, handleSubmit, formState, reset } = form;
  const errors = formState.errors;

  useEffect(() => reset(toForm(user)), [user, reset]);

  const save = useMutation({
    mutationFn: (v: FormValues) => {
      // Send empty optional strings as undefined so the server keeps validation simple.
      const opt = (s: string) => (s ? s : undefined);
      return patch<User>('/auth/me', {
        name: v.name,
        phone: opt(v.phone),
        company: opt(v.company),
        address: {
          line1: opt(v.address.line1),
          line2: opt(v.address.line2),
          city: opt(v.address.city),
          state: opt(v.address.state),
          postalCode: opt(v.address.postalCode),
          country: opt(v.address.country),
        },
      });
    },
    onSuccess: (u) => {
      if (u) setUser({ ...user!, ...u });
      setSavedAt(new Date());
      toast.success('Profile saved', { description: 'Checkout and new invoices will use these details.' });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not save profile')),
  });

  return (
    <div>
      <PageHeader eyebrow="Account" title="Profile" description="These details pre-fill checkout and appear on your invoices." />
      <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-6">
          <Panel title="Contact">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="name" error={errors.name?.message} className="sm:col-span-2">
                <Input id="name" autoComplete="name" {...register('name')} aria-invalid={!!errors.name} />
              </Field>
              <Field label="Phone" htmlFor="phone" error={errors.phone?.message}>
                <Input id="phone" autoComplete="tel" inputMode="tel" {...register('phone')} aria-invalid={!!errors.phone} />
              </Field>
              <Field label="Company" htmlFor="company" error={errors.company?.message} hint="Optional - shown on invoices">
                <Input id="company" autoComplete="organization" {...register('company')} aria-invalid={!!errors.company} />
              </Field>
            </div>
          </Panel>
          <Panel title="Delivery address">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Address line 1" htmlFor="line1" error={errors.address?.line1?.message} className="sm:col-span-2">
                <Input id="line1" autoComplete="address-line1" {...register('address.line1')} aria-invalid={!!errors.address?.line1} />
              </Field>
              <Field label="Address line 2" htmlFor="line2" className="sm:col-span-2">
                <Input id="line2" autoComplete="address-line2" {...register('address.line2')} />
              </Field>
              <Field label="City" htmlFor="city" error={errors.address?.city?.message}>
                <Input id="city" autoComplete="address-level2" {...register('address.city')} aria-invalid={!!errors.address?.city} />
              </Field>
              <Field label="State" htmlFor="state">
                <Input id="state" autoComplete="address-level1" {...register('address.state')} />
              </Field>
              <Field label="PIN / postal code" htmlFor="postalCode" error={errors.address?.postalCode?.message}>
                <Input id="postalCode" autoComplete="postal-code" inputMode="numeric" {...register('address.postalCode')} aria-invalid={!!errors.address?.postalCode} />
              </Field>
              <Field label="Country (ISO code)" htmlFor="country" error={errors.address?.country?.message}>
                <Input id="country" maxLength={2} className="uppercase" autoComplete="country" {...register('address.country')} aria-invalid={!!errors.address?.country} />
              </Field>
            </div>
          </Panel>
          {/* Sticky on mobile so the save action is always reachable on a long form. */}
          <div
            className={cn(
              'flex flex-wrap items-center justify-end gap-2 rounded-xl',
              formState.isDirty && 'sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-1 border bg-card/95 p-2 shadow-lift backdrop-blur lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none',
            )}
          >
            <p className="mr-auto pl-1 text-xs text-muted-foreground" aria-live="polite">
              {formState.isDirty ? (
                'You have unsaved changes'
              ) : savedAt ? (
                <span className="inline-flex items-center gap-1 text-forest">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Saved at {savedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </span>
              ) : (
                'All changes saved'
              )}
            </p>
            <Button type="button" variant="outline" onClick={() => reset(toForm(user))} disabled={!formState.isDirty || save.isPending}>
              Discard
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!formState.isDirty}>
              <Save /> Save profile
            </Button>
          </div>
        </div>
        <aside className="min-w-0">
          <Panel title="Account">
            <dl className="space-y-3">
              <Spec label="Email (sign-in)">{user?.email}</Spec>
              <Spec label="Role">{user?.role}</Spec>
              <Spec label="Member since">{formatDate(user?.createdAt)}</Spec>
            </dl>
            <p className="mt-4 text-xs text-muted-foreground">To change your sign-in email please contact support.</p>
          </Panel>
        </aside>
      </form>
    </div>
  );
}
