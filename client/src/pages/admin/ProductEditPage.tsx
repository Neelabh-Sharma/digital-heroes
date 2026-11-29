/**
 * Edit a product: copy, pricing (entered in rupees, stored in paise), dimensions, quantity, print settings,
 * materials/finishes assignment and configurable attributes. PATCH /products/:id.
 */
import { useEffect, useMemo, type MouseEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useForm, type UseFormRegister } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink } from 'lucide-react';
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
import { SaveBar, countErrors, focusFirstInvalid, useUnsavedChangesGuard } from '@/components/admin/adminUi';

const SECTIONS = [
  { id: 'details', label: 'Details' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'quantity', label: 'Quantity' },
  { id: 'dimensions', label: 'Dimensions' },
  { id: 'print', label: 'Print settings' },
  { id: 'materials', label: 'Materials' },
  { id: 'options', label: 'Options' },
];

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
  const products = useQuery({ queryKey: [...qk.products, 'admin-all'], queryFn: () => fetchPage<Product>('/products/admin/all', { status: 'all', limit: 100 }) });
  const product = products.data?.data.find((p) => p._id === productId);
  const materials = useQuery({ queryKey: [...qk.products, 'materials'], queryFn: () => get<Material[]>('/products/materials') });

  const form = useForm<FormValues>({ resolver: zodResolver(schema) });
  const { register, handleSubmit, formState, reset, watch, setValue } = form;
  const errors = formState.errors;
  const errorCount = countErrors(errors);
  useUnsavedChangesGuard(formState.isDirty);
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
    onSuccess: (_r, v) => {
      toast.success(`${v.name} saved`, { description: 'New quotes use the updated values. Existing orders keep their prices.' });
      reset(v); // clear dirty state immediately; the refetch below re-syncs server-normalised values
      qc.invalidateQueries({ queryKey: qk.products });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not save product')),
  });

  const substrates = useMemo(() => (materials.data ?? []).filter((m) => m.kind === 'substrate'), [materials.data]);
  const finishList = useMemo(() => (materials.data ?? []).filter((m) => m.kind === 'finish'), [materials.data]);

  if (products.isLoading)
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-6 xl:grid-cols-2">
          <Skeleton className="h-[420px] rounded-xl" />
          <Skeleton className="h-[420px] rounded-xl" />
        </div>
      </div>
    );
  if (products.isError) return <ErrorState message={errorMessage(products.error)} onRetry={() => products.refetch()} />;
  if (!product)
    return (
      <div className="space-y-4">
        <Link to="/admin/products" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-600 hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> Products
        </Link>
        <ErrorState message="This product no longer exists or the link is wrong." />
      </div>
    );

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
      <nav aria-label="Jump to section" className="sticky top-14 z-20 -mx-4 mb-6 overflow-x-auto border-b bg-background/95 px-4 py-2 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:bg-card/95 sm:px-2 sm:shadow-card">
        <ul className="flex gap-1">
          {SECTIONS.map((sec) => (
            <li key={sec.id}>
              <a href={`#${sec.id}`} onClick={(e) => jumpTo(e, sec.id)} className="block whitespace-nowrap rounded-md px-2.5 py-1.5 font-mono text-[11px] uppercase tracking-wider text-ink-600 transition-colors hover:bg-muted hover:text-ink">
                {sec.label}
                {sectionErrors(sec.id, errors) > 0 && <span className="ml-1 inline-block h-1.5 w-1.5 -translate-y-0.5 rounded-full bg-destructive" aria-label="has errors" />}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <form
        onSubmit={handleSubmit(
          (v) => save.mutate(v),
          (errs) => {
            const n = countErrors(errs);
            toast.error(`Fix ${n} field${n === 1 ? '' : 's'} before saving`, { description: 'Invalid fields are outlined in red.' });
            focusFirstInvalid();
          },
        )}
        className="space-y-6"
        noValidate
      >
        <div className="grid gap-6 xl:grid-cols-2">
          <section id="details" className="scroll-mt-32"><Panel title="Details" eyebrow="Storefront copy">
            <div className="grid gap-4">
              <Field label="Name" htmlFor="name" error={errors.name?.message}>
                <Input id="name" aria-invalid={!!errors.name} {...register('name')} />
              </Field>
              <Field label="Summary" htmlFor="summary" error={errors.summary?.message}>
                <Input id="summary" aria-invalid={!!errors.summary} {...register('summary')} />
              </Field>
              <Field label="Description" htmlFor="description" error={errors.description?.message}>
                <Textarea id="description" rows={5} aria-invalid={!!errors.description} {...register('description')} />
              </Field>
              <Field label="Highlights (one per line)" htmlFor="highlights">
                <Textarea id="highlights" rows={3} {...register('highlights')} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Tags (comma separated)" htmlFor="tags">
                  <Input id="tags" {...register('tags')} />
                </Field>
                <Field label="Lead time (days)" htmlFor="leadTimeDays" error={errors.leadTimeDays?.message}>
                  <Input id="leadTimeDays" type="number" inputMode="numeric" min={0} aria-invalid={!!errors.leadTimeDays} {...register('leadTimeDays', { valueAsNumber: true })} />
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
          </Panel></section>

          <div className="space-y-6">
            <section id="pricing" className="scroll-mt-32"><Panel title="Pricing" eyebrow="Rupees (₹) · stored as paise, ex tax">
              <div className="grid gap-4 sm:grid-cols-2">
                <NumField label="Base price per unit (₹)" name="pricing.baseUnitPrice" register={register} error={errors.pricing?.baseUnitPrice?.message} step="0.01" />
                <NumField label="Rate per cm² (₹)" name="pricing.ratePerSqCm" register={register} error={errors.pricing?.ratePerSqCm?.message} step="0.0001" />
                <NumField label="Setup fee per order (₹)" name="pricing.setupFee" register={register} error={errors.pricing?.setupFee?.message} step="0.01" />
                <NumField label="Minimum unit price (₹)" name="pricing.minUnitPrice" register={register} error={errors.pricing?.minUnitPrice?.message} step="0.01" />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Unit price = max(min, base + area × rate) × material/finish multipliers + options. Volume discounts & tax are configured under Pricing rules.</p>
            </Panel></section>
            <section id="quantity" className="scroll-mt-32"><Panel title="Quantity" eyebrow="Per order">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <NumField label="Min" name="quantity.min" register={register} error={errors.quantity?.min?.message} />
                <NumField label="Max" name="quantity.max" register={register} error={errors.quantity?.max?.message} />
                <NumField label="Step" name="quantity.step" register={register} error={errors.quantity?.step?.message} />
                <NumField label="Default" name="quantity.default" register={register} error={errors.quantity?.default?.message} />
              </div>
            </Panel></section>
          </div>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <section id="dimensions" className="scroll-mt-32"><Panel title="Dimensions" eyebrow="Millimetres">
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
          </Panel></section>
          <section id="print" className="scroll-mt-32"><Panel title="Print settings" eyebrow="Bleed, safe area, fonts">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <NumField label="Bleed (mm)" name="print.bleedMm" register={register} error={errors.print?.bleedMm?.message} step="0.1" />
              <NumField label="Safe margin (mm)" name="print.safeMm" register={register} error={errors.print?.safeMm?.message} step="0.1" />
              <NumField label="DPI" name="print.dpi" register={register} error={errors.print?.dpi?.message} />
              <Field label="Shape" htmlFor="shape">
                <NativeSelect
                  id="shape"
                  // NativeSelect does not forward refs, so it is controlled here rather than `register`ed.
                  value={watch('print.shape') ?? 'rect'}
                  onChange={(e) => setValue('print.shape', e.target.value as FormValues['print']['shape'], { shouldDirty: true, shouldValidate: true })}
                >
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
          </Panel></section>
        </div>

        <section id="materials" className="scroll-mt-32"><Panel title="Materials & finishes" eyebrow="Substrates & finishes offered">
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
        </Panel></section>

        <SaveBar dirty={formState.isDirty} saving={save.isPending} errorCount={formState.isSubmitted ? errorCount : 0} onDiscard={() => reset(toForm(product))} saveLabel="Save product" />
      </form>

      <section id="options" className="mt-6 scroll-mt-32">
        <Panel title="Configurable options" eyebrow="Attributes · saved individually">
          <AttributesEditor productId={product._id} />
        </Panel>
      </section>
    </div>
  );
}

function NumField({ label, name, register, error, step = '1' }: { label: string; name: Parameters<UseFormRegister<FormValues>>[0]; register: UseFormRegister<FormValues>; error?: string; step?: string }) {
  return (
    <Field label={label} htmlFor={name} error={error}>
      <Input id={name} type="number" inputMode="decimal" step={step} {...register(name, { valueAsNumber: true })} aria-invalid={!!error} className={error ? 'border-destructive focus-visible:ring-destructive' : undefined} />
    </Field>
  );
}

/** Smooth-scroll to a section without changing the URL hash (keeps the router state clean). */
function jumpTo(e: MouseEvent<HTMLAnchorElement>, id: string) {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const SECTION_FIELDS: Record<string, string[]> = {
  details: ['name', 'summary', 'description', 'highlights', 'tags', 'leadTimeDays'],
  pricing: ['pricing'],
  quantity: ['quantity'],
  dimensions: ['dimensions'],
  print: ['print'],
  materials: ['materials', 'finishes'],
};
function sectionErrors(id: string, errors: Record<string, unknown>) {
  return (SECTION_FIELDS[id] ?? []).reduce((n, k) => n + countErrors(errors[k]), 0);
}
