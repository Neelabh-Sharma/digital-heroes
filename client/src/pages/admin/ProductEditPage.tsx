/**
 * Edit a product: copy, pricing (entered in rupees, stored in paise), dimensions, quantity, print settings,
 * materials/finishes assignment and configurable attributes. PATCH /products/:id.
 */
import { useEffect, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useForm, type UseFormRegister } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, Save } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Checkbox, Switch } from '@/components/ui/misc';
import { errorMessage, get, patch } from '@/services/api';
import type { Material, Product } from '@/types/api';
import { fetchPage, qk, refId, toRupees } from '@/components/dashboard/lib';
import { NativeSelect, Panel } from '@/components/dashboard/ui';
import { AttributesEditor } from '@/components/admin/AttributesEditor';

const FONTS = ['Inter', 'Space Grotesk', 'Oswald', 'Roboto Slab', 'Bebas Neue', 'Playfair Display', 'JetBrains Mono'];
const num = (min = 0) => z.number({ invalid_type_error: 'Required' }).min(min);

const schema = z
  .object({
    name: z.string().trim().min(2).max(160),
    summary: z.string().trim().max(300),
    description: z.string().trim().max(5000),
    highlights: z.string(),
    tags: z.string(),
    leadTimeDays: num(0).int(),
    isActive: z.boolean(),
    supportsDesigner: z.boolean(),
    supportsUpload: z.boolean(),
    supportsVariableData: z.boolean(),
    pricing: z.object({ baseUnitPrice: num(), ratePerSqCm: num(), setupFee: num(), minUnitPrice: num() }),
    dimensions: z.object({ minWidthMm: num(1), maxWidthMm: num(1), minHeightMm: num(1), maxHeightMm: num(1), stepMm: num(0.1), defaultWidthMm: num(1), defaultHeightMm: num(1) }),
    quantity: z.object({ min: num(1).int(), max: num(1).int(), step: num(1).int(), default: num(1).int() }),
    print: z.object({
      bleedMm: num(0),
      safeMm: num(0),
      dpi: num(72).int(),
      shape: z.enum(['rect', 'rounded', 'circle']),
      cornerRadiusMm: num(0),
      minFontSizePt: num(1),
      maxFontSizePt: num(1),
      allowedFonts: z.array(z.string()),
    }),
    materials: z.array(z.string()),
    finishes: z.array(z.string()),
  })
  .superRefine((v, ctx) => {
    const d = v.dimensions;
    if (d.maxWidthMm < d.minWidthMm) ctx.addIssue({ code: 'custom', path: ['dimensions', 'maxWidthMm'], message: 'Must be ≥ min width' });
    if (d.maxHeightMm < d.minHeightMm) ctx.addIssue({ code: 'custom', path: ['dimensions', 'maxHeightMm'], message: 'Must be ≥ min height' });
    if (d.defaultWidthMm < d.minWidthMm || d.defaultWidthMm > d.maxWidthMm) ctx.addIssue({ code: 'custom', path: ['dimensions', 'defaultWidthMm'], message: 'Outside min/max' });
    if (d.defaultHeightMm < d.minHeightMm || d.defaultHeightMm > d.maxHeightMm) ctx.addIssue({ code: 'custom', path: ['dimensions', 'defaultHeightMm'], message: 'Outside min/max' });
    const qn = v.quantity;
    if (qn.max < qn.min) ctx.addIssue({ code: 'custom', path: ['quantity', 'max'], message: 'Must be ≥ min' });
    if (qn.default < qn.min || qn.default > qn.max) ctx.addIssue({ code: 'custom', path: ['quantity', 'default'], message: 'Outside min/max' });
    if (v.print.maxFontSizePt < v.print.minFontSizePt) ctx.addIssue({ code: 'custom', path: ['print', 'maxFontSizePt'], message: 'Must be ≥ min' });
    if (v.print.safeMm * 2 >= Math.min(d.minWidthMm, d.minHeightMm)) ctx.addIssue({ code: 'custom', path: ['print', 'safeMm'], message: 'Safe margin too large for the minimum size' });
  });
type FormValues = z.infer<typeof schema>;

function toForm(p: Product): FormValues {
  return {
    name: p.name,
    summary: p.summary ?? '',
    description: p.description ?? '',
    highlights: (p.highlights ?? []).join('\n'),
    tags: (p.tags ?? []).join(', '),
    leadTimeDays: p.leadTimeDays ?? 0,
    isActive: p.isActive,
    supportsDesigner: p.supportsDesigner,
    supportsUpload: p.supportsUpload,
    supportsVariableData: p.supportsVariableData,
    // paise -> rupees for editing
    pricing: { baseUnitPrice: toRupees(p.pricing?.baseUnitPrice), ratePerSqCm: toRupees(p.pricing?.ratePerSqCm), setupFee: toRupees(p.pricing?.setupFee), minUnitPrice: toRupees(p.pricing?.minUnitPrice) },
    dimensions: { ...p.dimensions },
    quantity: { ...p.quantity },
    print: { ...p.print, allowedFonts: p.print?.allowedFonts ?? [] },
    materials: (p.materials ?? []).map((m) => refId(m)!).filter(Boolean),
    finishes: (p.finishes ?? []).map((m) => refId(m)!).filter(Boolean),
  };
}

export default function AdminProductEditPage() {
  const { productId = '' } = useParams();
  const qc = useQueryClient();
  const products = useQuery({ queryKey: [...qk.products, 'admin-all'], queryFn: () => fetchPage<Product>('/products/admin/all', { status: 'all', limit: 200 }) });
  const product = products.data?.data.find((p) => p._id === productId);
  const materials = useQuery({ queryKey: [...qk.products, 'materials'], queryFn: () => get<Material[]>('/products/materials') });

  const form = useForm<FormValues>({ resolver: zodResolver(schema) });
  const { register, handleSubmit, formState, reset, watch, setValue } = form;
  const errors = formState.errors;
  useEffect(() => {
    if (product) reset(toForm(product));
  }, [product, reset]);

  const save = useMutation({
    mutationFn: (v: FormValues) =>
      patch<Product>(`/products/${productId}`, {
        ...v,
        highlights: v.highlights.split('\n').map((s) => s.trim()).filter(Boolean),
        tags: v.tags.split(',').map((s) => s.trim()).filter(Boolean),
        // rupees -> paise. ratePerSqCm may legitimately be fractional paise, so it is not rounded.
        pricing: {
          baseUnitPrice: Math.round(v.pricing.baseUnitPrice * 100),
          ratePerSqCm: Math.round(v.pricing.ratePerSqCm * 100 * 1000) / 1000,
          setupFee: Math.round(v.pricing.setupFee * 100),
          minUnitPrice: Math.round(v.pricing.minUnitPrice * 100),
        },
        dimensions: { ...product?.dimensions, ...v.dimensions },
      }),
    onSuccess: () => {
      toast.success('Product saved', { description: 'New quotes use the updated values. Existing orders keep their prices.' });
      qc.invalidateQueries({ queryKey: qk.products });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not save product')),
  });

  const substrates = useMemo(() => (materials.data ?? []).filter((m) => m.kind === 'substrate'), [materials.data]);
  const finishList = useMemo(() => (materials.data ?? []).filter((m) => m.kind === 'finish'), [materials.data]);

  if (products.isLoading) return <Skeleton className="h-[600px] rounded-xl" />;
  if (products.isError) return <ErrorState message={errorMessage(products.error)} onRetry={() => products.refetch()} />;
  if (!product) return <ErrorState message="Product not found" />;

  const toggleIn = (field: 'materials' | 'finishes' | 'print.allowedFonts', id: string, on: boolean) => {
    const cur = (watch(field) as string[]) ?? [];
    setValue(field, on ? [...new Set([...cur, id])] : cur.filter((x) => x !== id), { shouldDirty: true });
  };

  return (
    <div>
      <Link to="/admin/products" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-ink-600 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Products
      </Link>
      <PageHeader
        eyebrow={`Product · ${product.category?.name ?? ''}`}
        title={product.name}
        description={<span className="font-mono text-xs">{product.slug}</span>}
        actions={
          <Button asChild variant="outline" size="sm">
            <a href={`/p/${product.slug}`} target="_blank" rel="noreferrer">
              View on storefront <ExternalLink />
            </a>
          </Button>
        }
      />
      <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-6">
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Details">
            <div className="grid gap-4">
              <Field label="Name" htmlFor="name" error={errors.name?.message}>
                <Input id="name" {...register('name')} />
              </Field>
              <Field label="Summary" htmlFor="summary" error={errors.summary?.message}>
                <Input id="summary" {...register('summary')} />
              </Field>
              <Field label="Description" htmlFor="description" error={errors.description?.message}>
                <Textarea id="description" rows={5} {...register('description')} />
              </Field>
              <Field label="Highlights (one per line)" htmlFor="highlights">
                <Textarea id="highlights" rows={3} {...register('highlights')} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Tags (comma separated)" htmlFor="tags">
                  <Input id="tags" {...register('tags')} />
                </Field>
                <Field label="Lead time (days)" htmlFor="leadTimeDays" error={errors.leadTimeDays?.message}>
                  <Input id="leadTimeDays" type="number" {...register('leadTimeDays', { valueAsNumber: true })} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {(['isActive', 'supportsDesigner', 'supportsUpload', 'supportsVariableData'] as const).map((k) => (
                  <label key={k} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
                    {{ isActive: 'Active on storefront', supportsDesigner: 'Online designer', supportsUpload: 'File upload', supportsVariableData: 'Variable data (CSV)' }[k]}
                    <Switch checked={!!watch(k)} onCheckedChange={(v) => setValue(k, v, { shouldDirty: true })} />
                  </label>
                ))}
              </div>
            </div>
          </Panel>

          <div className="space-y-6">
            <Panel title="Pricing" eyebrow="Rupees (₹) · stored as paise, ex tax">
              <div className="grid gap-4 sm:grid-cols-2">
                <NumField label="Base price per unit (₹)" name="pricing.baseUnitPrice" register={register} error={errors.pricing?.baseUnitPrice?.message} step="0.01" />
                <NumField label="Rate per cm² (₹)" name="pricing.ratePerSqCm" register={register} error={errors.pricing?.ratePerSqCm?.message} step="0.0001" />
                <NumField label="Setup fee per order (₹)" name="pricing.setupFee" register={register} error={errors.pricing?.setupFee?.message} step="0.01" />
                <NumField label="Minimum unit price (₹)" name="pricing.minUnitPrice" register={register} error={errors.pricing?.minUnitPrice?.message} step="0.01" />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Unit price = max(min, base + area × rate) × material/finish multipliers + options. Volume discounts & tax are configured under Pricing rules.</p>
            </Panel>
            <Panel title="Quantity">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <NumField label="Min" name="quantity.min" register={register} error={errors.quantity?.min?.message} />
                <NumField label="Max" name="quantity.max" register={register} error={errors.quantity?.max?.message} />
                <NumField label="Step" name="quantity.step" register={register} error={errors.quantity?.step?.message} />
                <NumField label="Default" name="quantity.default" register={register} error={errors.quantity?.default?.message} />
              </div>
            </Panel>
          </div>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Dimensions" eyebrow="Millimetres">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <NumField label="Min width" name="dimensions.minWidthMm" register={register} error={errors.dimensions?.minWidthMm?.message} step="0.1" />
              <NumField label="Max width" name="dimensions.maxWidthMm" register={register} error={errors.dimensions?.maxWidthMm?.message} step="0.1" />
              <NumField label="Default width" name="dimensions.defaultWidthMm" register={register} error={errors.dimensions?.defaultWidthMm?.message} step="0.1" />
              <NumField label="Min height" name="dimensions.minHeightMm" register={register} error={errors.dimensions?.minHeightMm?.message} step="0.1" />
              <NumField label="Max height" name="dimensions.maxHeightMm" register={register} error={errors.dimensions?.maxHeightMm?.message} step="0.1" />
              <NumField label="Default height" name="dimensions.defaultHeightMm" register={register} error={errors.dimensions?.defaultHeightMm?.message} step="0.1" />
              <NumField label="Step" name="dimensions.stepMm" register={register} error={errors.dimensions?.stepMm?.message} step="0.1" />
            </div>
            {!!product.dimensions?.presets?.length && (
              <p className="mt-3 font-mono text-[11px] text-muted-foreground">Presets: {product.dimensions.presets.map((p) => `${p.label} ${p.widthMm}×${p.heightMm}`).join(' · ')}</p>
            )}
          </Panel>
          <Panel title="Print settings">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <NumField label="Bleed (mm)" name="print.bleedMm" register={register} error={errors.print?.bleedMm?.message} step="0.1" />
              <NumField label="Safe margin (mm)" name="print.safeMm" register={register} error={errors.print?.safeMm?.message} step="0.1" />
              <NumField label="DPI" name="print.dpi" register={register} error={errors.print?.dpi?.message} />
              <Field label="Shape" htmlFor="shape">
                <NativeSelect id="shape" {...register('print.shape')}>
                  <option value="rect">Rectangle</option>
                  <option value="rounded">Rounded</option>
                  <option value="circle">Circle</option>
                </NativeSelect>
              </Field>
              <NumField label="Corner radius (mm)" name="print.cornerRadiusMm" register={register} step="0.1" />
              <div />
              <NumField label="Min font (pt)" name="print.minFontSizePt" register={register} error={errors.print?.minFontSizePt?.message} step="0.5" />
              <NumField label="Max font (pt)" name="print.maxFontSizePt" register={register} error={errors.print?.maxFontSizePt?.message} step="0.5" />
            </div>
            <div className="mt-4">
              <div className="eyebrow mb-2">Allowed fonts (none ticked = all seven)</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {FONTS.map((f) => (
                  <label key={f} className="flex items-center gap-2 text-sm" style={{ fontFamily: f }}>
                    <Checkbox checked={(watch('print.allowedFonts') ?? []).includes(f)} onCheckedChange={(v) => toggleIn('print.allowedFonts', f, v === true)} />
                    {f}
                  </label>
                ))}
              </div>
            </div>
          </Panel>
        </div>

        <Panel title="Materials & finishes">
          {materials.isLoading ? (
            <Skeleton className="h-24" />
          ) : materials.isError ? (
            <p className="text-sm text-red-700">{errorMessage(materials.error)}</p>
          ) : (
            <div className="grid gap-6 md:grid-cols-2">
              {[
                { title: 'Substrates', list: substrates, field: 'materials' as const },
                { title: 'Finishes', list: finishList, field: 'finishes' as const },
              ].map((g) => (
                <div key={g.field}>
                  <div className="eyebrow mb-2">{g.title}</div>
                  <div className="space-y-1.5">
                    {g.list.map((m) => (
                      <label key={m._id} className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm">
                        <Checkbox checked={(watch(g.field) ?? []).includes(m._id)} onCheckedChange={(v) => toggleIn(g.field, m._id, v === true)} />
                        {m.swatch && <span className="h-4 w-4 shrink-0 rounded-full border" style={{ background: m.swatch }} />}
                        <span className="min-w-0 flex-1 truncate">{m.name}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">×{m.priceMultiplier}</span>
                        {!m.isActive && <span className="font-mono text-[10px] uppercase text-red-700">inactive</span>}
                      </label>
                    ))}
                    {!g.list.length && <p className="text-sm text-muted-foreground">None defined.</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <div className="sticky bottom-20 z-10 flex justify-end gap-2 rounded-xl border bg-card/95 p-3 shadow-lift backdrop-blur lg:bottom-4">
          <span className="mr-auto self-center text-xs text-muted-foreground">{formState.isDirty ? 'Unsaved changes' : 'All changes saved'}</span>
          <Button type="button" variant="outline" disabled={!formState.isDirty} onClick={() => reset(toForm(product))}>
            Discard
          </Button>
          <Button type="submit" loading={save.isPending} disabled={!formState.isDirty}>
            <Save /> Save product
          </Button>
        </div>
      </form>

      <Panel title="Configurable options" eyebrow="Attributes" className="mt-6">
        <AttributesEditor productId={product._id} />
      </Panel>
    </div>
  );
}

function NumField({ label, name, register, error, step = '1' }: { label: string; name: Parameters<UseFormRegister<FormValues>>[0]; register: UseFormRegister<FormValues>; error?: string; step?: string }) {
  return (
    <Field label={label} htmlFor={name} error={error}>
      <Input id={name} type="number" step={step} {...register(name, { valueAsNumber: true })} aria-invalid={!!error} />
    </Field>
  );
}
