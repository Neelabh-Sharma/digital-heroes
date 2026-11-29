/**
 * Designer session orchestration: loads product / design / template from the deep link,
 * initialises the document store, and implements save (POST/PATCH /designs), server proof
 * preview, export, admin "save as template", local draft autosave, CSV attachment and
 * add-to-cart. UI components stay presentational.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errorCode, errorMessage, get, patch, post } from '@/services/api';
import type { CsvJob, Design, DesignInput, ProductDetail, QuoteRequest, Template } from '@/types/api';
import { useCart } from '@/store/cart';
import { useAuth } from '@/store/auth';
import { useDesigner } from './useDesignerStore';
import { useDesignerAssets } from './useDesignerAssets';
import { useDesignerQuote } from './useDesignerQuote';
import { clamp, scaleElementsToSize, type PrintContext } from '@/utils/designMath';
import { normaliseForSave, sortByZ } from '@/utils/designElements';
import { parseDeepLink } from '@/utils/designDeepLink';
import { parseServerIssues, validateDesign, type DesignIssue } from '@/utils/designValidation';
import { designPlaceholders } from '@/utils/designText';
import { defaultOptions, type DesignerConfig } from '@/components/designer/OrderPanel';
import type { ExportFormat } from '@/components/designer/DesignerToolbar';

/** Product-specific token suggestions (contract: bibs / lanyards / MTB boards). */
const PRODUCT_TOKENS: Record<string, string[]> = {
  'running-race-bibs': ['bib', 'name'],
  'event-lanyard-passes': ['name', 'role'],
  'mtb-handlebar-number-boards': ['number', 'rider'],
};

interface DraftRecord {
  savedAt: number;
  designId?: string;
  doc: { name: string; widthMm: number; heightMm: number; background: string; elements: Design['elements'] };
}
const draftKey = (slug: string, designId?: string) => `dh-designer-draft:${slug}:${designId ?? 'new'}`;
const readDraft = (key: string): DraftRecord | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as DraftRecord) : null;
  } catch {
    return null;
  }
};

export function buildPrintContext(product: ProductDetail['product'], widthMm: number, heightMm: number): PrintContext {
  return {
    widthMm,
    heightMm,
    bleedMm: product.print.bleedMm,
    safeMm: product.print.safeMm,
    dpi: product.print.dpi,
    shape: product.print.shape,
    cornerRadiusMm: product.print.cornerRadiusMm,
    minFontSizePt: product.print.minFontSizePt,
    maxFontSizePt: product.print.maxFontSizePt,
    allowedFonts: product.print.allowedFonts ?? [],
  };
}

function clampSize(product: ProductDetail['product'], w?: number, h?: number) {
  const d = product.dimensions;
  return {
    widthMm: clamp(w ?? d.defaultWidthMm, d.minWidthMm, d.maxWidthMm),
    heightMm: clamp(h ?? d.defaultHeightMm, d.minHeightMm, d.maxHeightMm),
  };
}

export function useDesignerSession(slug: string) {
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  // the deep link is read once; later URL updates (design id after first save) must not reload
  const link = useMemo(() => parseDeepLink(sp), []); // eslint-disable-line react-hooks/exhaustive-deps
  const isAdmin = useAuth((s) => s.user?.role === 'admin');

  const productQ = useQuery({ queryKey: ['designer', 'product', slug], queryFn: () => get<ProductDetail>(`/products/${slug}`), staleTime: 5 * 60_000 });
  const designQ = useQuery({ queryKey: ['designer', 'design', link.designId], queryFn: () => get<Design>(`/designs/${link.designId}`), enabled: !!link.designId, retry: false, staleTime: Infinity });
  const templateQ = useQuery({
    queryKey: ['designer', 'template', link.templateId],
    queryFn: () => get<Template>(`/templates/${link.templateId}`),
    enabled: !!link.templateId && !link.designId,
    retry: false,
    staleTime: Infinity,
  });

  const detail = productQ.data;
  const [config, setConfig] = useState<DesignerConfig | null>(null);
  const [initialised, setInitialised] = useState(false);
  const [csvJob, setCsvJob] = useState<CsvJob | null>(null);
  const [attachedJobId, setAttachedJobId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [preview, setPreview] = useState<{ open: boolean; url?: string; loading: boolean; error?: string }>({ open: false, loading: false });
  const [templateSaving, setTemplateSaving] = useState(false);

  const elements = useDesigner((s) => s.elements);
  const ctx = useDesigner((s) => s.ctx);
  const serverIssues = useDesigner((s) => s.serverIssues);
  const assets = useDesignerAssets(elements);

  /* ---------------- initialisation ---------------- */
  const loadError = productQ.error ?? designQ.error ?? (templateQ.error && !link.designId ? templateQ.error : null);
  const ready = !!detail && (!link.designId || !!designQ.data || !!designQ.error) && (!link.templateId || !!link.designId || !!templateQ.data || !!templateQ.error);

  useEffect(() => {
    if (!ready || initialised || !detail) return;
    const { product, attributes } = detail;
    const design = designQ.data;
    const template = !design ? templateQ.data : undefined;
    let size = clampSize(product, link.widthMm ?? template?.widthMm, link.heightMm ?? template?.heightMm);
    if (design) size = { widthMm: design.widthMm, heightMm: design.heightMm };
    const pctx = buildPrintContext(product, size.widthMm, size.heightMm);

    let doc = { name: `${product.name} design`, widthMm: size.widthMm, heightMm: size.heightMm, background: '#FFFFFF', elements: [] as Design['elements'] };
    if (design) doc = { name: design.name, widthMm: design.widthMm, heightMm: design.heightMm, background: design.background || '#FFFFFF', elements: sortByZ(design.elements) };
    else if (template) doc = { ...doc, name: template.name, background: template.background || '#FFFFFF', elements: scaleElementsToSize(sortByZ(template.elements), template, pctx) };

    useDesigner.getState().load({ ctx: pctx, doc, designId: design?._id, templateId: design?.template ?? template?._id, version: design?.version });

    const cfg = design?.configuration;
    const q = product.quantity;
    setConfig({
      quantity: clamp(link.quantity ?? cfg?.quantity ?? q.default, q.min, q.max),
      materialId: link.materialId ?? cfg?.materialId ?? product.materials[0]?._id,
      finishId: link.finishId ?? cfg?.finishId ?? product.finishes[0]?._id,
      options: link.options ?? (cfg?.options as DesignerConfig['options'] | undefined) ?? defaultOptions(attributes),
    });
    setInitialised(true);

    if (link.templateId && !design && templateQ.error) toast.error('That template could not be loaded - starting from a blank canvas.');

    // offer an unsaved local draft
    const draft = readDraft(draftKey(slug, design?._id));
    if (draft && (!design || draft.savedAt > Date.parse(design.updatedAt))) {
      toast('Unsaved draft found on this device', {
        description: `From ${new Date(draft.savedAt).toLocaleString()}`,
        duration: 15000,
        action: {
          label: 'Restore',
          onClick: () => {
            const s = useDesigner.getState();
            const dctx = buildPrintContext(product, draft.doc.widthMm, draft.doc.heightMm);
            s.load({ ctx: dctx, doc: draft.doc, designId: s.designId, templateId: s.templateId, version: s.version, dirty: true });
          },
        },
      });
    }
  }, [ready, initialised, detail, designQ.data, templateQ.data, templateQ.error, link, slug]);

  /* ---------------- local draft autosave + unload guard ---------------- */
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const unsub = useDesigner.subscribe((s, prev) => {
      if (!s.dirty || (s.elements === prev.elements && s.name === prev.name && s.background === prev.background && s.widthMm === prev.widthMm)) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        const st = useDesigner.getState();
        const rec: DraftRecord = { savedAt: Date.now(), designId: st.designId, doc: { name: st.name, widthMm: st.widthMm, heightMm: st.heightMm, background: st.background, elements: st.elements } };
        try {
          localStorage.setItem(draftKey(slug, st.designId), JSON.stringify(rec));
        } catch {
          /* storage full / disabled - drafts are best-effort */
        }
      }, 800);
    });
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (useDesigner.getState().dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      unsub();
      if (t) clearTimeout(t);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [slug]);

  /* ---------------- validation ---------------- */
  const clientIssues = useMemo(() => (ctx ? validateDesign(elements, ctx, assets) : []), [elements, ctx, assets]);
  const issues: DesignIssue[] = useMemo(() => [...serverIssues, ...clientIssues], [serverIssues, clientIssues]);
  const issuesByElement = useMemo(() => {
    const out: Record<string, 'error' | 'warning'> = {};
    for (const i of issues) if (i.elementId && out[i.elementId] !== 'error') out[i.elementId] = i.severity;
    return out;
  }, [issues]);
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.length - errorCount;

  /* ---------------- quote ---------------- */
  const quoteReq: QuoteRequest | null = useMemo(
    () =>
      detail && config && ctx
        ? { productId: detail.product._id, widthMm: ctx.widthMm, heightMm: ctx.heightMm, quantity: config.quantity, materialId: config.materialId, finishId: config.finishId, options: config.options }
        : null,
    [detail, config, ctx],
  );
  const quoteQ = useDesignerQuote(quoteReq);

  /* ---------------- save ---------------- */
  const inflight = useRef<Promise<string | null> | null>(null);
  const save = useCallback(
    (opts: { quiet?: boolean } = {}): Promise<string | null> => {
      if (inflight.current) return inflight.current;
      const run = async (): Promise<string | null> => {
        const s = useDesigner.getState();
        if (!detail || !s.ctx) return null;
        const errs = validateDesign(s.elements, s.ctx, assets).filter((i) => i.severity === 'error');
        if (errs.length) {
          toast.error(`Fix ${errs.length} print-area issue${errs.length > 1 ? 's' : ''} before saving`, { description: errs[0].message });
          return null;
        }
        const snapshotElements = s.elements;
        const body: DesignInput = {
          productId: detail.product._id,
          templateId: s.templateId,
          name: s.name.trim() || `${detail.product.name} design`,
          widthMm: s.widthMm,
          heightMm: s.heightMm,
          background: s.background,
          elements: normaliseForSave(s.elements),
          configuration: quoteReq ?? undefined,
        };
        setSaving(true);
        try {
          const saved = s.designId ? await patch<Design>(`/designs/${s.designId}`, body) : await post<Design>('/designs', body);
          const unchanged = useDesigner.getState().elements === snapshotElements;
          useDesigner.setState({ designId: saved._id, version: saved.version, dirty: !unchanged, serverIssues: [] });
          try {
            localStorage.removeItem(draftKey(slug, undefined));
            localStorage.removeItem(draftKey(slug, saved._id));
          } catch {
            /* ignore */
          }
          if (sp.get('design') !== saved._id) {
            const next = new URLSearchParams(sp);
            next.set('design', saved._id);
            next.delete('template');
            setSp(next, { replace: true });
          }
          if (!opts.quiet) toast.success(s.designId ? 'Design saved' : 'Design saved to your account');
          return saved._id;
        } catch (err) {
          const code = errorCode(err);
          if (code === 'DESIGN_OUT_OF_BOUNDS' || code === 'VALIDATION_ERROR') {
            const parsed = parseServerIssues(err, s.elements);
            useDesigner.getState().setServerIssues(parsed);
            toast.error('The print server rejected some elements', { description: parsed[0]?.message });
          } else toast.error(errorMessage(err, 'Could not save design'));
          return null;
        } finally {
          setSaving(false);
        }
      };
      inflight.current = run().finally(() => (inflight.current = null));
      return inflight.current;
    },
    [detail, assets, quoteReq, slug, sp, setSp],
  );

  const ensureSaved = useCallback(async (): Promise<string | null> => {
    const s = useDesigner.getState();
    if (s.designId && !s.dirty) return s.designId;
    return save({ quiet: true });
  }, [save]);

  /* ---------------- proof preview / export ---------------- */
  const renderPreview = useCallback(async () => {
    setPreview({ open: true, loading: true });
    const id = await ensureSaved();
    if (!id) return setPreview({ open: true, loading: false, error: 'Save the design first - resolve the issues listed in pre-flight.' });
    try {
      const r = await post<{ url: string }>(`/designs/${id}/preview`);
      setPreview({ open: true, loading: false, url: r.url });
    } catch (err) {
      setPreview({ open: true, loading: false, error: errorMessage(err, 'The print engine could not render a preview') });
    }
  }, [ensureSaved]);

  const exportAs = useCallback(
    async (format: ExportFormat) => {
      // open the tab synchronously (inside the click) so pop-up blockers allow it
      const win = window.open('', '_blank');
      setExporting(true);
      try {
        const id = await ensureSaved();
        if (!id) {
          win?.close();
          return;
        }
        const r = await get<{ url: string }>(`/designs/${id}/export`, { format });
        if (win) win.location.href = r.url;
        // pop-up blocked: never navigate away from the designer - offer the link instead
        else toast.success(`${format.toUpperCase()} export ready`, { duration: 20000, action: { label: 'Open', onClick: () => window.open(r.url, '_blank', 'noopener') } });
      } catch (err) {
        win?.close();
        toast.error(errorMessage(err, 'Export failed'));
      } finally {
        setExporting(false);
      }
    },
    [ensureSaved],
  );

  /* ---------------- templates ---------------- */
  const saveAsTemplate = useCallback(
    async (v: { name: string; description: string }) => {
      const s = useDesigner.getState();
      if (!detail || !s.ctx) return false;
      const errs = validateDesign(s.elements, s.ctx, assets).filter((i) => i.severity === 'error');
      if (errs.length) {
        toast.error('Resolve print-area errors before saving a template', { description: errs[0].message });
        return false;
      }
      setTemplateSaving(true);
      try {
        await post<Template>('/templates', {
          product: detail.product._id,
          name: v.name,
          description: v.description || undefined,
          widthMm: s.widthMm,
          heightMm: s.heightMm,
          background: s.background,
          elements: normaliseForSave(s.elements),
          placeholders: designPlaceholders(s.elements),
        });
        toast.success(`Template "${v.name}" saved`);
        void productQ.refetch();
        return true;
      } catch (err) {
        toast.error(errorMessage(err, 'Could not save template'));
        return false;
      } finally {
        setTemplateSaving(false);
      }
    },
    [detail, assets, productQ],
  );

  const applyTemplate = useCallback(
    async (templateId: string) => {
      const s = useDesigner.getState();
      if (!s.ctx) return;
      if (s.elements.length && !window.confirm('Replace the current layout with this template? You can undo this.')) return;
      try {
        const t = await get<Template>(`/templates/${templateId}`);
        useDesigner.setState({ templateId: t._id });
        s.replaceElements(scaleElementsToSize(sortByZ(t.elements), t, s.ctx));
        if (t.background) s.setBackground(t.background);
        toast.success(`Template "${t.name}" applied`);
      } catch (err) {
        toast.error(errorMessage(err, 'Could not load template'));
      }
    },
    [],
  );

  const resizeDocument = useCallback(
    (w: number, h: number) => {
      if (!detail) return;
      const size = clampSize(detail.product, w, h);
      useDesigner.getState().resizeDocument(buildPrintContext(detail.product, size.widthMm, size.heightMm));
    },
    [detail],
  );

  /* ---------------- CSV attach ---------------- */
  const attachCsv = useCallback(
    (job: CsvJob) => {
      if (!detail || !config) return;
      const q = detail.product.quantity;
      const qty = clamp(job.stats.valid, q.min, q.max);
      if (qty !== job.stats.valid) toast.warning(`Quantity adjusted to ${qty} (product allows ${q.min}-${q.max}).`);
      setAttachedJobId(job._id);
      setCsvJob(job);
      setConfig({ ...config, quantity: qty });
    },
    [detail, config],
  );

  /* ---------------- cart ---------------- */
  const addToCart = useCallback(async () => {
    if (!detail || !config) return;
    const s0 = useDesigner.getState();
    if (s0.ctx && validateDesign(s0.elements, s0.ctx, assets).some((i) => i.severity === 'error')) {
      toast.error('Resolve the print-area errors before adding to cart');
      return;
    }
    setAdding(true);
    try {
      const id = await ensureSaved();
      if (!id) return;
      const s = useDesigner.getState();
      const quote = quoteQ.data;
      if (!quote) {
        toast.error('Waiting for a price - try again in a moment');
        return;
      }
      const { product } = detail;
      useCart.getState().add({
        item: {
          productId: product._id,
          widthMm: s.widthMm,
          heightMm: s.heightMm,
          quantity: config.quantity,
          materialId: config.materialId,
          finishId: config.finishId,
          options: config.options,
          designId: id,
          ...(attachedJobId ? { csvJobId: attachedJobId } : {}),
        },
        productName: product.name,
        productSlug: product.slug,
        categoryName: product.category?.name ?? '',
        image: product.images?.[0] ?? `/images/products/${product.slug}.svg`,
        materialName: quote.material?.name ?? product.materials.find((m) => m._id === config.materialId)?.name,
        finishName: quote.finish?.name ?? product.finishes.find((m) => m._id === config.finishId)?.name,
        optionSummary: quote.options.map((o) => `${o.label}: ${o.valueLabel}`),
        artworkLabel: `Design: ${s.name}`,
        quote,
      });
      toast.success('Added to cart');
      navigate('/cart');
    } finally {
      setAdding(false);
    }
  }, [detail, config, assets, ensureSaved, quoteQ.data, attachedJobId, navigate]);

  const tokens = useMemo(() => {
    if (!detail) return [];
    const t = [...(PRODUCT_TOKENS[detail.product.slug] ?? []), ...detail.templates.flatMap((x) => x.placeholders ?? [])];
    return Array.from(new Set(t));
  }, [detail]);

  return {
    detail,
    loadError,
    initialised,
    config,
    setConfig,
    assets,
    issues,
    issuesByElement,
    errorCount,
    warningCount,
    quoteQ,
    save,
    saving,
    ensureSaved,
    preview,
    setPreview,
    renderPreview,
    exportAs,
    exporting,
    isAdmin,
    saveAsTemplate,
    templateSaving,
    applyTemplate,
    resizeDocument,
    csvJob,
    setCsvJob,
    attachedJobId,
    attachCsv,
    detachCsv: () => setAttachedJobId(null),
    addToCart,
    adding,
    tokens,
    retry: () => {
      void productQ.refetch();
      if (link.designId) void designQ.refetch();
    },
  };
}
