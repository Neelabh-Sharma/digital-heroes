/** Store settings (GET/PATCH /admin/settings), proof automation, and the audit log viewer. */
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { errorMessage, get, patch } from '@/services/api';
import { qk } from '@/components/dashboard/lib';
import { Panel } from '@/components/dashboard/ui';
import { normaliseSettings } from '@/components/admin/adminTypes';
import { AuditLogTable } from '@/components/admin/AuditLogTable';

const schema = z.object({
  businessName: z.string().trim().min(2).max(160),
  supportEmail: z.string().trim().email('Valid email required'),
  businessAddress: z.string().trim().max(500),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^[0-9]{2}[A-Z0-9]{13}$/.test(v), 'GSTIN is 15 characters'),
  proofWatermark: z.string().trim().min(3).max(60),
  invoicePrefix: z.string().trim().min(1).max(8).regex(/^[A-Z0-9-]+$/i, 'Letters, digits and dashes'),
  orderPrefix: z.string().trim().min(1).max(8).regex(/^[A-Z0-9-]+$/i, 'Letters, digits and dashes'),
  autoIssueProofs: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

export default function AdminSettingsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: [...qk.admin, 'settings'], queryFn: () => get<unknown>('/admin/settings'), select: normaliseSettings });
  const form = useForm<FormValues>({ resolver: zodResolver(schema) });
  const { register, handleSubmit, formState, reset, watch, setValue } = form;
  const errors = formState.errors;

  useEffect(() => {
    const s = q.data;
    if (!s) return;
    reset({
      businessName: String(s.businessName ?? ''),
      supportEmail: String(s.supportEmail ?? ''),
      businessAddress: String(s.businessAddress ?? ''),
      gstin: String(s.gstin ?? ''),
      proofWatermark: String(s.proofWatermark ?? 'PROOF - NOT FOR PRINT'),
      invoicePrefix: String(s.invoicePrefix ?? 'INV'),
      orderPrefix: String(s.orderPrefix ?? 'DH'),
      autoIssueProofs: s.autoIssueProofs !== false,
    });
  }, [q.data, reset]);

  const save = useMutation({
    mutationFn: (v: FormValues) => patch('/admin/settings', v),
    onSuccess: () => {
      toast.success('Settings saved');
      qc.invalidateQueries({ queryKey: [...qk.admin, 'settings'] });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not save settings')),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Business"
        title="Settings"
        description={
          <>
            Business details used on invoices and proofs. Volume discounts and tax live under{' '}
            <Link to="/admin/products" className="font-semibold text-copper-700 hover:underline">
              Products & pricing → Pricing rules
            </Link>
            .
          </>
        }
      />
      {q.isLoading ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="grid gap-6 xl:grid-cols-2">
          <Panel title="Business details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Business name" htmlFor="businessName" error={errors.businessName?.message} className="sm:col-span-2">
                <Input id="businessName" {...register('businessName')} />
              </Field>
              <Field label="Support email" htmlFor="supportEmail" error={errors.supportEmail?.message}>
                <Input id="supportEmail" type="email" {...register('supportEmail')} />
              </Field>
              <Field label="GSTIN" htmlFor="gstin" error={errors.gstin?.message}>
                <Input id="gstin" className="font-mono uppercase" {...register('gstin')} />
              </Field>
              <Field label="Registered address" htmlFor="businessAddress" error={errors.businessAddress?.message} className="sm:col-span-2">
                <Textarea id="businessAddress" rows={3} {...register('businessAddress')} />
              </Field>
              <Field label="Invoice number prefix" htmlFor="invoicePrefix" error={errors.invoicePrefix?.message}>
                <Input id="invoicePrefix" className="font-mono uppercase" {...register('invoicePrefix')} />
              </Field>
              <Field label="Order number prefix" htmlFor="orderPrefix" error={errors.orderPrefix?.message} hint="Applies to new orders only">
                <Input id="orderPrefix" className="font-mono uppercase" {...register('orderPrefix')} />
              </Field>
            </div>
          </Panel>
          <div className="space-y-6">
            <Panel title="Proofing">
              <div className="space-y-4">
                <Field label="Proof watermark text" htmlFor="proofWatermark" error={errors.proofWatermark?.message} hint="Stamped across every customer-facing proof image and PDF.">
                  <Input id="proofWatermark" {...register('proofWatermark')} />
                </Field>
                <label className="flex items-start justify-between gap-4 rounded-lg border p-3">
                  <span>
                    <span className="block text-sm font-medium">Auto-issue proofs after payment</span>
                    <span className="block text-xs text-muted-foreground">When on, paid orders move straight to ARTWORK and proof v1 is issued for every item. Turn off to review artwork manually first.</span>
                  </span>
                  <Switch checked={!!watch('autoIssueProofs')} onCheckedChange={(v) => setValue('autoIssueProofs', v, { shouldDirty: true })} aria-label="Auto-issue proofs" />
                </label>
              </div>
            </Panel>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={!formState.isDirty} onClick={() => reset()}>
                Discard
              </Button>
              <Button type="submit" loading={save.isPending} disabled={!formState.isDirty}>
                <Save /> Save settings
              </Button>
            </div>
          </div>
        </form>
      )}

      <Panel title="Audit log" eyebrow="Security">
        <AuditLogTable />
      </Panel>
    </div>
  );
}
