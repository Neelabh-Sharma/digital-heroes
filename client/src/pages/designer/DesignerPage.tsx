/**
 * Full-screen web-to-print designer: /designer/:productSlug (deep link params in the query).
 * Desktop: insert/layers/data panel | canvas | properties/order panel (both collapsible).
 * Mobile / tablet (<1024px): canvas + bottom action bar opening bottom-sheet panels.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Database, Layers, Plus, ShoppingCart, SlidersHorizontal, Receipt } from 'lucide-react';
import { useDesigner } from '@/hooks/useDesignerStore';
import { useDesignerSession } from '@/hooks/useDesignerSession';
import { useDesignerKeyboard } from '@/hooks/useDesignerKeyboard';
import { useDesignerFonts } from '@/hooks/useDesignerAssets';
import { errorMessage } from '@/services/api';
import { ErrorState, Logo } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { DesignCanvas } from '@/components/designer/DesignCanvas';
import { DesignerToolbar } from '@/components/designer/DesignerToolbar';
import { InsertPanel } from '@/components/designer/InsertPanel';
import { LayersPanel } from '@/components/designer/LayersPanel';
import { PropertiesPanel } from '@/components/designer/PropertiesPanel';
import { OrderPanel } from '@/components/designer/OrderPanel';
import { MobileSheet } from '@/components/designer/MobileSheet';
import { LeaveDialog, ProofPreviewDialog, SaveTemplateDialog } from '@/components/designer/DesignerDialogs';
import { DesignerSkeleton } from '@/components/designer/DesignerSkeleton';
import { PreflightPopover } from '@/components/designer/DesignerChrome';
import { constrainElement } from '@/utils/designMath';
import { VariableDataPanel } from '@/components/csv/VariableDataPanel';
import { formatMoney, cn } from '@/lib/utils';

type LeftTab = 'insert' | 'layers' | 'data';
type RightTab = 'properties' | 'order';
type Sheet = LeftTab | RightTab | null;

const PANELS_KEY = 'dh-designer-panels';
function readPanels(): { left: boolean; right: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(PANELS_KEY) ?? 'null') as { left?: unknown; right?: unknown } | null;
    return { left: v?.left !== false, right: v?.right !== false };
  } catch {
    return { left: true, right: true };
  }
}

function TabBar<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string; badge?: string }[] }) {
  return (
    <div className="flex shrink-0 border-b px-2" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn(
            '-mb-px flex h-11 items-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition-colors',
            value === t.value ? 'border-copper text-ink' : 'border-transparent text-ink-400 hover:text-ink',
          )}
        >
          {t.label}
          {t.badge && <span className="rounded bg-copper-100 px-1 font-mono text-[9px] text-copper-700">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

export default function DesignerPage() {
  const { productSlug = '' } = useParams();
  const navigate = useNavigate();
  const session = useDesignerSession(productSlug);
  const fontsTick = useDesignerFonts();
  const dirty = useDesigner((s) => s.dirty);
  const ctx = useDesigner((s) => s.ctx);
  const name = useDesigner((s) => s.name);
  const selectedId = useDesigner((s) => s.selectedId);
  const requestTextFocus = useDesigner((s) => s.requestTextFocus);
  const select = useDesigner((s) => s.select);

  const [left, setLeft] = useState<LeftTab>('insert');
  const [right, setRight] = useState<RightTab>('properties');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [panels, setPanels] = useState(readPanels);
  useEffect(() => {
    try {
      localStorage.setItem(PANELS_KEY, JSON.stringify(panels));
    } catch {
      /* per-device convenience only */
    }
  }, [panels]);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);

  const { save } = session;
  const onSave = useCallback(() => void save(), [save]);
  useDesignerKeyboard({ enabled: session.initialised, onSave });

  const onEditText = useCallback(
    (id: string) => {
      select(id);
      setRight('properties');
      setPanels((p) => (p.right ? p : { ...p, right: true }));
      if (window.matchMedia('(max-width: 1023px)').matches) setSheet('properties');
      // let the panel mount before focusing
      setTimeout(requestTextFocus, 30);
    },
    [select, requestTextFocus],
  );

  const goBack = () => (dirty ? setLeaveOpen(true) : navigate(`/p/${productSlug}`));

  if (session.loadError)
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-background p-6">
        <Logo />
        <div className="w-full max-w-md">
          <ErrorState message={errorMessage(session.loadError, 'This product or design could not be loaded.')} onRetry={session.retry} />
        </div>
        <Button variant="outline" asChild>
          <Link to="/products">Back to catalogue</Link>
        </Button>
      </div>
    );
  if (!session.initialised || !session.detail || !ctx || !session.config) return <DesignerSkeleton />;

  const { detail, config } = session;
  const product = detail.product;
  if (!product.supportsDesigner)
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-background p-6 text-center">
        <Logo />
        <p className="max-w-sm text-sm text-muted-foreground">{product.name} is produced from uploaded print-ready artwork rather than the online designer.</p>
        <Button asChild>
          <Link to={`/p/${product.slug}`}>Upload artwork instead</Link>
        </Button>
      </div>
    );

  const vdp = product.supportsVariableData;
  const sizeLabel = `${ctx.widthMm} × ${ctx.heightMm} mm`;
  const quote = session.quoteQ.data;
  const quoteError = session.quoteQ.error ? errorMessage(session.quoteQ.error, 'Could not price this configuration') : undefined;
  const csvRows = session.attachedJobId && session.csvJob?._id === session.attachedJobId ? session.csvJob.stats.valid : null;
  const blockReason = session.errorCount ? `Resolve ${session.errorCount} print-area error${session.errorCount > 1 ? 's' : ''} first` : undefined;

  const fixAll = session.errorCount
    ? () => {
        const st = useDesigner.getState();
        if (st.ctx) st.replaceElements(st.elements.map((e) => constrainElement(e, st.ctx!)));
      }
    : undefined;

  const leftTabs: { value: LeftTab; label: string; badge?: string }[] = [
    { value: 'insert', label: 'Insert' },
    { value: 'layers', label: 'Layers' },
    ...(vdp ? [{ value: 'data' as const, label: 'Variable data', badge: session.attachedJobId ? 'ON' : undefined }] : []),
  ];

  const insert = <InsertPanel templates={detail.templates} onPickTemplate={(id) => void session.applyTemplate(id)} onInserted={() => setSheet(null)} />;
  const layers = <LayersPanel issuesByElement={session.issuesByElement} onPicked={() => setSheet(null)} />;
  const data = vdp ? (
    <VariableDataPanel
      tokens={session.tokens}
      job={session.csvJob}
      onJob={session.setCsvJob}
      attachedJobId={session.attachedJobId}
      onAttach={session.attachCsv}
      onDetach={session.detachCsv}
      ensureSaved={session.ensureSaved}
    />
  ) : null;
  const props = (
    <PropertiesPanel product={product} assets={session.assets} issues={session.issues} tokens={vdp ? session.tokens : undefined} fontsTick={fontsTick} onResizeDocument={session.resizeDocument} />
  );
  const order = (cta = true) => (
    <OrderPanel
      showCta={cta}
      onPreview={() => void session.renderPreview()}
      detail={detail}
      config={config}
      onConfig={session.setConfig}
      quote={quote}
      quoteLoading={session.quoteQ.isFetching}
      quoteError={quoteError}
      sizeLabel={sizeLabel}
      csvRows={csvRows}
      onAddToCart={() => void session.addToCart()}
      adding={session.adding}
      blockReason={blockReason}
    />
  );

  const sheetTitle: Record<Exclude<Sheet, null>, string> = { insert: 'Insert', layers: 'Layers', data: 'Variable data', properties: selectedId ? 'Edit element' : 'Document', order: 'Order & price' };
  const sheetContent: Record<Exclude<Sheet, null>, JSX.Element | null> = { insert, layers, data, properties: props, order: order(false) };
  const priceText = quote ? formatMoney(quote.total, quote.currency) : quoteError ? 'Unavailable' : '…';
  const cartBar = (
    <div className="flex shrink-0 items-center gap-3 border-t bg-paper-50 px-4 py-3">
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => (sheet ? setSheet('order') : setRight('order'))}>
        <p className="eyebrow">
          {config.quantity} pcs · incl. tax
        </p>
        <p className={cn('font-display text-lg font-bold tabular-nums transition-opacity', session.quoteQ.isFetching && 'opacity-60')}>{priceText}</p>
      </button>
      <Button onClick={() => void session.addToCart()} loading={session.adding} disabled={!quote || !!blockReason} title={blockReason}>
        <ShoppingCart /> Add to cart
      </Button>
    </div>
  );

  return (
    <div className="fixed inset-0 flex flex-col bg-background">
      <DesignerToolbar
        productName={product.name}
        sizeLabel={sizeLabel}
        onBack={goBack}
        onSave={onSave}
        saving={session.saving}
        onPreview={() => void session.renderPreview()}
        onExport={(f) => void session.exportAs(f)}
        exporting={session.exporting}
        isAdmin={session.isAdmin}
        onSaveTemplate={() => setTplOpen(true)}
        errors={session.errorCount}
        warnings={session.warningCount}
        saveStatus={session.saveStatus}
        issues={session.issues}
        onFixAll={fixAll}
        leftOpen={panels.left}
        rightOpen={panels.right}
        onToggleLeft={() => setPanels((p) => ({ ...p, left: !p.left }))}
        onToggleRight={() => setPanels((p) => ({ ...p, right: !p.right }))}
      />

      <div className="flex min-h-0 flex-1">
        {/* left panel (desktop) */}
        <aside className={cn('hidden w-[288px] shrink-0 flex-col border-r bg-card', panels.left && 'lg:flex')} aria-label="Insert and layers">
          <TabBar value={left} onChange={setLeft} tabs={leftTabs} />
          <div className="min-h-0 flex-1 overflow-y-auto">{left === 'insert' ? insert : left === 'layers' ? layers : data}</div>
        </aside>

        <main className="relative min-w-0 flex-1">
          <DesignCanvas assets={session.assets} fontsTick={fontsTick} issuesByElement={session.issuesByElement} onEditText={onEditText} />
          {session.attachedJobId && (
            <div className="pointer-events-none absolute left-[34px] top-[30px] rounded-md bg-forest px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-paper shadow-sm">
              Variable data · {csvRows ?? 0} rows
            </div>
          )}
          {/* right panel collapsed: keep price + primary action reachable */}
          {!panels.right && (
            <div className="absolute right-3 top-[30px] hidden items-center gap-2 rounded-lg border bg-card/95 p-1 pl-3 shadow-card backdrop-blur lg:flex">
              <span className={cn('font-display text-sm font-bold tabular-nums', session.quoteQ.isFetching && 'opacity-60')}>{priceText}</span>
              <Button size="sm" onClick={() => void session.addToCart()} loading={session.adding} disabled={!quote || !!blockReason} title={blockReason}>
                <ShoppingCart /> Add to cart
              </Button>
            </div>
          )}
          {/* pre-flight lives in the toolbar on md+; float it over the canvas on phones */}
          <div className="absolute right-3 top-[30px] md:hidden">
            <PreflightPopover variant="floating" issues={session.issues} errors={session.errorCount} warnings={session.warningCount} onFixAll={fixAll} />
          </div>
        </main>

        {/* right panel (desktop) */}
        <aside className={cn('hidden w-[320px] shrink-0 flex-col border-l bg-card', panels.right && 'lg:flex')} aria-label="Properties and order">
          <TabBar
            value={right}
            onChange={setRight}
            tabs={[
              { value: 'properties', label: selectedId ? 'Element' : 'Document' },
              { value: 'order', label: 'Order & price' },
            ]}
          />
          <div className="min-h-0 flex-1 overflow-y-auto">{right === 'properties' ? props : order()}</div>
          {right === 'properties' && cartBar}
        </aside>
      </div>

      {/* mobile action bar */}
      <nav className="relative z-50 flex h-[calc(3.5rem+env(safe-area-inset-bottom))] shrink-0 items-stretch border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Designer panels">
        {(
          [
            { key: 'insert', label: 'Add', icon: <Plus /> },
            { key: 'layers', label: 'Layers', icon: <Layers /> },
            { key: 'properties', label: selectedId ? 'Edit' : 'Document', icon: <SlidersHorizontal />, hot: !!selectedId },
            ...(vdp ? [{ key: 'data', label: 'Data', icon: <Database /> }] : []),
            { key: 'order', label: quote ? formatMoney(quote.total, quote.currency) : 'Price', icon: <Receipt />, hot: true },
          ] as { key: Exclude<Sheet, null>; label: string; icon: JSX.Element; hot?: boolean }[]
        ).map((b) => (
          <button
            key={b.key}
            type="button"
            onClick={() => setSheet((s) => (s === b.key ? null : b.key))}
            aria-pressed={sheet === b.key}
            className={cn(
              'relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors [&_svg]:h-5 [&_svg]:w-5',
              sheet === b.key ? 'text-copper' : b.hot ? 'text-ink' : 'text-ink-400',
            )}
          >
            {sheet === b.key && <span className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-copper" />}
            {b.icon}
            <span className="max-w-full truncate px-1">{b.label}</span>
          </button>
        ))}
      </nav>
      <MobileSheet open={!!sheet} title={sheet ? sheetTitle[sheet] : ''} onClose={() => setSheet(null)} tall={sheet === 'data' || sheet === 'order'} footer={sheet === 'order' ? cartBar : undefined} className="bottom-[calc(3.5rem+env(safe-area-inset-bottom))]">
        {sheet ? sheetContent[sheet] : null}
      </MobileSheet>

      <ProofPreviewDialog
        open={session.preview.open}
        onOpenChange={(o) => session.setPreview((p) => ({ ...p, open: o }))}
        url={session.preview.url}
        loading={session.preview.loading}
        error={session.preview.error}
        onRefresh={() => void session.renderPreview()}
      />
      {session.isAdmin && (
        <SaveTemplateDialog
          open={tplOpen}
          onOpenChange={setTplOpen}
          defaultName={name}
          saving={session.templateSaving}
          onSave={async (v) => {
            if (await session.saveAsTemplate(v)) setTplOpen(false);
          }}
        />
      )}
      <LeaveDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        saving={session.saving}
        onDiscard={() => {
          useDesigner.setState({ dirty: false });
          navigate(`/p/${productSlug}`);
        }}
        onSaveAndLeave={async () => {
          if (await save({ quiet: true })) navigate(`/p/${productSlug}`);
        }}
      />
    </div>
  );
}
