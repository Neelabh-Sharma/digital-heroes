import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, ArrowDown, Check, ChevronRight, Layers, PenTool, Ruler as RulerIcon, Upload } from 'lucide-react';
import { toast } from 'sonner';
import type { ArtworkFile, ProductDetail } from '@/types/api';
import { productImage, useProductDetail } from '@/hooks/useCatalog';
import { useQuote } from '@/hooks/useQuote';
import { useCart } from '@/store/cart';
import { SizePicker, validateSize } from '@/components/pricing/SizePicker';
import { MaterialSwatches } from '@/components/pricing/MaterialSwatches';
import { AttributeField } from '@/components/pricing/AttributeField';
import { QuantityPicker, buildQuickPicks, clampQty } from '@/components/pricing/QuantityPicker';
import { Money } from '@/components/pricing/PriceBreakdown';
import { ProductImage } from '@/components/product/ProductCard';
import { SizePreview } from '@/components/product/SizePreview';
import { PricePanel } from '@/components/product/PricePanel';
import { ArtworkStep } from '@/components/product/ArtworkStep';
import { defaultConfig, missingRequired, optionSummary, toQuoteRequest, type ProductConfig } from '@/components/product/config';
import { CropFrame, SpecLabel } from '@/components/site/Decor';
import { divisionMeta } from '@/components/site/divisions';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { ErrorState } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { errorMessage } from '@/services/api';
import { cn, formatMoney } from '@/lib/utils';
import NotFoundPage from './NotFoundPage';

export default function ProductDetailPage() {
  const { productSlug } = useParams();
  const { data, isLoading, error, refetch } = useProductDetail(productSlug);
  useDocumentTitle(data?.product.name);

  if (isLoading) return <DetailSkeleton />;
  if (error) {
    const status = (error as { response?: { status?: number } }).response?.status;
    if (status === 404) return <NotFoundPage />;
    return (
      <div className="container py-12">
        <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />
      </div>
    );
  }
  if (!data) return null;
  return <ProductView key={data.product._id} detail={data} />;
}

/** Applies ?w=&h=&qty= overrides (e.g. from the home-page demo) when they are in range. */
function initialConfig(detail: ProductDetail, params: URLSearchParams): ProductConfig {
  const c = defaultConfig(detail);
  const { dimensions: d, quantity: q } = detail.product;
  const w = Number(params.get('w'));
  const h = Number(params.get('h'));
  if (w && h && !Object.keys(validateSize(d, w, h)).length) {
    c.widthMm = w;
    c.heightMm = h;
  }
  const qty = Number(params.get('qty'));
  if (qty) c.quantity = clampQty(qty, q.min, q.max, q.step);
  return c;
}

function ProductView({ detail }: { detail: ProductDetail }) {
  const { product, attributes, discountTiers, tax } = detail;
  const [params] = useSearchParams();
  const [config, setConfig] = useState<ProductConfig>(() => initialConfig(detail, params));
  const artworkRef = useRef<HTMLDivElement>(null);
  const addLine = useCart((s) => s.add);
  const navigate = useNavigate();
  const meta = divisionMeta(product.category?.slug);
  const sortedAttrs = useMemo(() => [...attributes].sort((a, b) => a.sortOrder - b.sortOrder), [attributes]);

  const patch = (p: Partial<ProductConfig>) => setConfig((c) => ({ ...c, ...p }));

  // Client-side pre-checks avoid pointless 422 round-trips; the server re-validates everything.
  const sizeErrors = validateSize(product.dimensions, config.widthMm, config.heightMm);
  const missing = missingRequired(sortedAttrs, config.options);
  const clientIssues = [
    ...Object.values(sizeErrors),
    ...missing.map((a) => `Choose ${a.label.toLowerCase()}`),
    ...(product.materials.length && !config.materialId ? ['Choose a material'] : []),
  ];
  const request = clientIssues.length ? null : toQuoteRequest(product._id, config);
  const { quote, isUpdating, error } = useQuote(request);

  const fieldError = (path: string) => error?.fields.find((f) => f.path === path || f.path.endsWith(`.${path}`))?.message;
  const canProceed = !clientIssues.length && !error && !!quote && !isUpdating;
  const blockedReason = clientIssues[0] ?? (error ? error.message : isUpdating ? 'Updating price…' : undefined);

  const quickPicks = buildQuickPicks(product.quantity.min, product.quantity.max, product.quantity.step, [
    product.quantity.default,
    ...discountTiers.map((t) => t.minQty).filter((m) => m > 1),
  ]);
  const material = product.materials.find((m) => m._id === config.materialId);
  const finish = product.finishes.find((m) => m._id === config.finishId);

  const scrollToArtwork = () => artworkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  /** Jump to the first invalid field (or the top of the configurator) and focus it. */
  const scrollToConfigure = () => {
    const invalid = document.querySelector<HTMLElement>('#configure [aria-invalid="true"]');
    if (invalid) {
      invalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
      invalid.focus({ preventScroll: true });
    } else document.getElementById('configure')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // The sticky mobile bar steps aside once the artwork step (with its own primary button) is on screen.
  const [artworkInView, setArtworkInView] = useState(false);
  useEffect(() => {
    const el = artworkRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setArtworkInView(!!e?.isIntersecting), { rootMargin: '0px 0px -35% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const addUploads = (files: ArtworkFile[]) => {
    if (!quote) return;
    const first = files[0]!;
    addLine({
      item: { ...toQuoteRequest(product._id, config), artworkFileIds: files.map((f) => f._id) },
      productName: product.name,
      productSlug: product.slug,
      categoryName: product.category?.name ?? '',
      image: productImage(product),
      materialName: material?.name,
      finishName: finish?.name,
      optionSummary: optionSummary(sortedAttrs, config.options),
      artworkLabel: `Upload: ${first.originalName}${files.length > 1 ? ` +${files.length - 1}` : ''}`,
      quote,
    });
    toast.success(`${product.name} added to cart`, { action: { label: 'View cart', onClick: () => navigate('/cart') } });
  };

  let step = 0;
  const nextStep = () => String(++step).padStart(2, '0');

  return (
    <div className="pb-28 lg:pb-0">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="container pt-6">
        <ol className="flex flex-wrap items-center gap-1 font-mono text-[11px] uppercase tracking-[0.12em] text-ink-400">
          <li>
            <Link to="/products" className="hover:text-ink">
              Catalogue
            </Link>
          </li>
          <ChevronRight className="h-3 w-3" aria-hidden />
          {product.category && (
            <>
              <li>
                <Link to={`/products/${product.category.slug}`} className="hover:text-ink">
                  {product.category.name}
                </Link>
              </li>
              <ChevronRight className="h-3 w-3" aria-hidden />
            </>
          )}
          <li aria-current="page" className="text-ink">
            {product.name}
          </li>
        </ol>
      </nav>

      {/* Hero */}
      <section className="container grid gap-8 pt-6 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:pt-8">
        <div className="min-w-0">
          <CropFrame className="m-2.5">
            <div className="overflow-hidden rounded-xl border border-ink/10 bg-card shadow-card">
              <ProductImage src={productImage(product)} alt={product.name} className="aspect-[4/3]" />
            </div>
          </CropFrame>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { k: 'Size range', v: `${product.dimensions.minWidthMm}–${product.dimensions.maxWidthMm} mm` },
              { k: 'Bleed', v: `${product.print.bleedMm} mm` },
              { k: 'Resolution', v: `${product.print.dpi} dpi` },
              { k: 'Lead time', v: `${product.leadTimeDays} days` },
            ].map((s) => (
              <div key={s.k} className="rounded-lg border border-ink/10 bg-paper-50 px-3 py-2.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">{s.k}</div>
                <div className="mt-0.5 text-sm font-semibold text-ink">{s.v}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <SpecLabel k={meta?.code ?? 'DIV'} v={product.category?.name} />
          </div>
          <h1 className="mt-3 font-display text-4xl font-bold leading-[1.05] text-ink sm:text-5xl">{product.name}</h1>
          {product.summary && <p className="mt-4 text-lg leading-relaxed text-ink-600">{product.summary}</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            {product.supportsDesigner && <Capability icon={<PenTool className="h-3.5 w-3.5" />} label="Online designer" />}
            {product.supportsUpload && <Capability icon={<Upload className="h-3.5 w-3.5" />} label="Upload print-ready" />}
            {product.supportsVariableData && <Capability icon={<Layers className="h-3.5 w-3.5" />} label="CSV variable data" accent />}
          </div>
          {product.highlights.length > 0 && (
            <ul className="mt-6 space-y-2.5">
              {product.highlights.map((h) => (
                <li key={h} className="flex gap-3 text-[15px] text-ink-700">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-forest text-paper">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  {h}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-8 flex flex-wrap items-end gap-x-8 gap-y-4 border-t border-dashed border-ink/15 pt-6">
            <div>
              <div className="eyebrow">Your configuration · incl. {tax.label}</div>
              <div className="mt-1 font-display text-3xl font-bold text-ink">{quote ? <Money value={quote.total} currency={quote.currency} /> : product.fromPrice != null ? `from ${formatMoney(product.fromPrice)}` : '—'}</div>
            </div>
            <Button size="lg" onClick={() => document.getElementById('configure')?.scrollIntoView({ behavior: 'smooth' })}>
              Configure <ArrowDown />
            </Button>
          </div>
        </div>
      </section>

      {/* Configurator */}
      <section id="configure" className="container mt-14 scroll-mt-20 lg:mt-20">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <div className="eyebrow mb-2 flex items-center gap-2">
              <span className="inline-block h-px w-6 bg-copper" aria-hidden /> Configure
            </div>
            <h2 className="font-display text-3xl font-bold text-ink">Build your job</h2>
          </div>
          <span className="hidden font-mono text-[11px] uppercase tracking-[0.14em] text-ink-400 sm:block">Prices update live from our pricing engine</span>
        </div>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10">
          <div className="min-w-0 space-y-4">
            <Step n={nextStep()} title="Size & orientation" aside={<RulerIcon className="h-4 w-4" />}>
              <div className="grid gap-6 md:grid-cols-[1fr_260px]">
                <SizePicker dimensions={product.dimensions} width={config.widthMm} height={config.heightMm} onChange={(w, h) => patch({ widthMm: w, heightMm: h })} />
                <div className="hidden rounded-lg border border-ink/10 bg-paper-50 md:block">
                  <SizePreview product={product} widthMm={config.widthMm} heightMm={config.heightMm} swatch={material?.swatch} className="h-full w-full" />
                </div>
              </div>
              {(fieldError('widthMm') || fieldError('heightMm')) && <p className="mt-2 text-xs text-destructive">{fieldError('widthMm') ?? fieldError('heightMm')}</p>}
            </Step>

            {product.materials.length > 0 && (
              <Step n={nextStep()} title="Material">
                <MaterialSwatches label="Substrate" items={product.materials} value={config.materialId} onChange={(id) => patch({ materialId: id })} />
                {fieldError('materialId') && <p className="mt-2 text-xs text-destructive">{fieldError('materialId')}</p>}
              </Step>
            )}

            {product.finishes.length > 0 && (
              <Step n={nextStep()} title="Finish">
                <MaterialSwatches label="Finish" items={product.finishes} value={config.finishId} onChange={(id) => patch({ finishId: id })} />
                {fieldError('finishId') && <p className="mt-2 text-xs text-destructive">{fieldError('finishId')}</p>}
              </Step>
            )}

            {sortedAttrs.length > 0 && (
              <Step n={nextStep()} title="Options">
                <div className="grid gap-5 sm:grid-cols-2">
                  {sortedAttrs.map((a) => (
                    <AttributeField
                      key={a._id}
                      attribute={a}
                      value={config.options[a.key]}
                      onChange={(v) => setConfig((c) => ({ ...c, options: { ...c.options, [a.key]: v } }))}
                      error={fieldError(`options.${a.key}`) ?? fieldError(a.key)}
                      className={a.type === 'text' || (a.type === 'select' && a.options.length > 3) ? 'sm:col-span-2' : undefined}
                    />
                  ))}
                </div>
              </Step>
            )}

            <Step n={nextStep()} title="Quantity">
              <QuantityPicker
                value={config.quantity}
                onChange={(q) => patch({ quantity: q })}
                min={product.quantity.min}
                max={product.quantity.max}
                step={product.quantity.step}
                quickPicks={quickPicks}
                discounts={discountTiers}
                className="max-w-md"
              />
              {fieldError('quantity') && <p className="mt-2 text-xs text-destructive">{fieldError('quantity')}</p>}
            </Step>

            {/* Mobile: the full quote sits between configuration and artwork */}
            <div className="lg:hidden">
              <PricePanel
                quote={quote}
                updating={isUpdating}
                error={error}
                clientIssues={clientIssues}
                tiers={discountTiers}
                quantity={config.quantity}
                maxQty={product.quantity.max}
                leadTimeDays={product.leadTimeDays}
                onQuantity={(q) => patch({ quantity: clampQty(q, product.quantity.min, product.quantity.max, product.quantity.step) })}
                onContinue={scrollToArtwork}
              />
            </div>

            <div ref={artworkRef} id="artwork" className="scroll-mt-20">
              <Step n={nextStep()} title="Artwork" highlight>
                <ArtworkStep detail={detail} config={config} canProceed={canProceed} blockedReason={blockedReason} onAddUploads={addUploads} />
              </Step>
            </div>
          </div>

          <aside className="hidden lg:block" aria-label="Price summary">
            <div className="sticky top-20">
              <PricePanel
                quote={quote}
                updating={isUpdating}
                error={error}
                clientIssues={clientIssues}
                tiers={discountTiers}
                quantity={config.quantity}
                maxQty={product.quantity.max}
                leadTimeDays={product.leadTimeDays}
                onQuantity={(q) => patch({ quantity: clampQty(q, product.quantity.min, product.quantity.max, product.quantity.step) })}
                onContinue={scrollToArtwork}
              />
            </div>
          </aside>

        </div>
      </section>

      {/* Details & specs */}
      <section className="container mt-16 grid gap-10 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <div className="eyebrow mb-2">About this product</div>
          <h2 className="font-display text-2xl font-bold text-ink">Made for the job, not the catalogue</h2>
          <div className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-ink-600">{product.description || product.summary}</div>
        </div>
        <div className="overflow-hidden rounded-xl border border-ink/10 bg-card">
          <div className="border-b border-ink/10 bg-paper-200/50 px-4 py-2.5">
            <span className="eyebrow">Technical specification</span>
          </div>
          <dl className="divide-y divide-ink/10 text-sm">
            {[
              ['Width', `${product.dimensions.minWidthMm}–${product.dimensions.maxWidthMm} mm (step ${product.dimensions.stepMm} mm)`],
              ['Height', `${product.dimensions.minHeightMm}–${product.dimensions.maxHeightMm} mm`],
              ['Quantity', `${product.quantity.min.toLocaleString('en-IN')}–${product.quantity.max.toLocaleString('en-IN')}`],
              ['Shape', product.print.shape === 'rounded' ? `Rounded corners (${product.print.cornerRadiusMm} mm)` : product.print.shape === 'circle' ? 'Circle / oval' : 'Rectangle'],
              ['Bleed / safe area', `${product.print.bleedMm} mm / ${product.print.safeMm} mm`],
              ['Artwork resolution', `${product.print.dpi} dpi minimum`],
              ['Font sizes', `${product.print.minFontSizePt}–${product.print.maxFontSizePt} pt`],
              ['Materials', product.materials.map((m) => m.name).join(', ') || '—'],
              ['Finishes', product.finishes.map((m) => m.name).join(', ') || '—'],
              ['Lead time', `${product.leadTimeDays} working days after proof approval`],
            ].map(([k, v]) => (
              <div key={k} className="grid grid-cols-[130px_1fr] gap-3 px-4 py-2.5">
                <dt className="font-mono text-[11px] uppercase tracking-wider text-ink-400">{k}</dt>
                <dd className="text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Sticky mobile price / CTA bar */}
      <MobilePriceBar
        total={quote?.total}
        unit={quote?.unitPriceInclTax}
        currency={quote?.currency}
        discountPercent={quote?.discount.percent ?? 0}
        quantity={config.quantity}
        updating={isUpdating}
        issue={clientIssues[0] ?? error?.message}
        ctaLabel={product.supportsDesigner ? 'Design it' : 'Add artwork'}
        hidden={artworkInView}
        onContinue={scrollToArtwork}
        onFix={scrollToConfigure}
      />
    </div>
  );
}

function MobilePriceBar({
  total,
  unit,
  currency,
  discountPercent,
  quantity,
  updating,
  issue,
  ctaLabel,
  hidden,
  onContinue,
  onFix,
}: {
  total?: number;
  unit?: number;
  currency?: string;
  discountPercent: number;
  quantity: number;
  updating: boolean;
  issue?: string;
  ctaLabel: string;
  hidden: boolean;
  onContinue: () => void;
  onFix: () => void;
}) {
  const reduce = useReducedMotion();
  const blocked = !!issue;
  return (
    <AnimatePresence initial={!reduce}>
      {!hidden && (
        <motion.div
          key="bar"
          initial={reduce ? { opacity: 0 } : { y: 88 }}
          animate={reduce ? { opacity: 1 } : { y: 0 }}
          exit={reduce ? { opacity: 0 } : { y: 88 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/10 bg-paper/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 shadow-[0_-8px_24px_-16px_rgba(20,26,38,.35)] backdrop-blur-md lg:hidden"
          role="region"
          aria-label="Price and next step"
        >
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="min-w-0 flex-1" aria-live="polite">
              {blocked ? (
                <>
                  <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.14em] text-amber-700">
                    <AlertCircle className="h-3 w-3" aria-hidden /> Needs attention
                  </div>
                  <div className="truncate text-sm font-semibold text-ink">{issue}</div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">
                    <span className="truncate">{updating ? 'Pricing…' : `${quantity.toLocaleString('en-IN')} pcs · incl. GST`}</span>
                    {discountPercent > 0 && !updating && <span className="shrink-0 rounded bg-forest-100 px-1 text-forest">−{discountPercent}%</span>}
                  </div>
                  <div className={cn('flex items-baseline gap-2 transition-opacity', updating && 'opacity-70')}>
                    <span className="font-display text-xl font-bold text-ink">{total != null ? <Money value={total} currency={currency} /> : '—'}</span>
                    {unit != null && <span className="truncate text-xs text-ink-400">{formatMoney(unit, currency)}/unit</span>}
                  </div>
                </>
              )}
            </div>
            {blocked ? (
              <Button variant="outline" onClick={onFix} className="h-11 shrink-0 px-4">
                Fix options
              </Button>
            ) : (
              <Button onClick={onContinue} disabled={total == null} className="h-11 shrink-0 px-5">
                {ctaLabel} <ArrowDown />
              </Button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Step({ n, title, children, aside, highlight }: { n: string; title: string; children: ReactNode; aside?: ReactNode; highlight?: boolean }) {
  return (
    <section className={cn('rounded-xl border bg-card p-5 shadow-card sm:p-6', highlight ? 'border-copper/40' : 'border-ink/10')} aria-labelledby={`step-${n}`}>
      <header className="mb-5 flex items-center gap-3">
        <span className={cn('flex h-7 min-w-[2.25rem] items-center justify-center rounded-md px-1.5 font-mono text-[11px] font-semibold', highlight ? 'bg-copper text-paper' : 'bg-ink text-paper')}>{n}</span>
        <h3 id={`step-${n}`} className="font-display text-lg font-semibold text-ink">
          {title}
        </h3>
        {aside && <span className="ml-auto text-ink-300">{aside}</span>}
      </header>
      {children}
    </section>
  );
}

function Capability({ icon, label, accent }: { icon: ReactNode; label: string; accent?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium', accent ? 'border-forest/30 bg-forest-100 text-forest' : 'border-ink/15 bg-card text-ink-700')}>
      {icon}
      {label}
    </span>
  );
}

function DetailSkeleton() {
  return (
    <div className="container grid gap-10 py-10 lg:grid-cols-2">
      <Skeleton className="aspect-[4/3] w-full rounded-xl" />
      <div className="space-y-4">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-12 w-3/4" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="mt-8 h-40 w-full" />
      </div>
    </div>
  );
}
