/** Document inspector (nothing selected): name, finished size, background, print spec, checks. */
import { useEffect, useState } from 'react';
import type { Product } from '@/types/api';
import { useDesigner } from '@/hooks/useDesignerStore';
import { constrainElement } from '@/utils/designMath';
import type { DesignIssue } from '@/utils/designValidation';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ColorField, NumberField, Section } from './controls';
import { IssueList } from './IssueList';
import { cn } from '@/lib/utils';

export function DocumentProperties({ product, issues, onResize }: { product: Product; issues: DesignIssue[]; onResize: (w: number, h: number) => void }) {
  const name = useDesigner((s) => s.name);
  const setName = useDesigner((s) => s.setName);
  const background = useDesigner((s) => s.background);
  const setBackground = useDesigner((s) => s.setBackground);
  const widthMm = useDesigner((s) => s.widthMm);
  const heightMm = useDesigner((s) => s.heightMm);
  const ctx = useDesigner((s) => s.ctx);
  const elements = useDesigner((s) => s.elements);
  const replace = useDesigner((s) => s.replaceElements);
  const d = product.dimensions;
  const [w, setW] = useState(widthMm);
  const [h, setH] = useState(heightMm);
  useEffect(() => {
    setW(widthMm);
    setH(heightMm);
  }, [widthMm, heightMm]);
  const changed = Math.abs(w - widthMm) > 0.01 || Math.abs(h - heightMm) > 0.01;
  const snapStep = (v: number) => (d.stepMm > 0 ? Math.round(v / d.stepMm) * d.stepMm : v);

  return (
    <div>
      <Section title="Design">
        <Input value={name} onChange={(e) => setName(e.target.value)} className="h-9" aria-label="Design name" maxLength={120} />
      </Section>
      <Section title="Finished size">
        {d.presets.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {d.presets.map((p) => {
              const active = Math.abs(p.widthMm - widthMm) < 0.01 && Math.abs(p.heightMm - heightMm) < 0.01;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => onResize(p.widthMm, p.heightMm)}
                  className={cn('rounded-md border px-2 py-1 text-left text-[11px] leading-tight', active ? 'border-copper bg-copper-100/60 text-copper-700' : 'hover:bg-muted')}
                >
                  <span className="block font-medium">{p.label}</span>
                  <span className="font-mono text-[10px] text-ink-400">
                    {p.widthMm}×{p.heightMm}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="flex gap-1.5">
          <NumberField label="W" unit="mm" value={w} step={d.stepMm || 1} min={d.minWidthMm} max={d.maxWidthMm} onChange={(v) => setW(snapStep(v))} />
          <NumberField label="H" unit="mm" value={h} step={d.stepMm || 1} min={d.minHeightMm} max={d.maxHeightMm} onChange={(v) => setH(snapStep(v))} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="font-mono text-[10px] text-ink-400">
            {d.minWidthMm}-{d.maxWidthMm} × {d.minHeightMm}-{d.maxHeightMm} mm
          </p>
          <Button size="sm" variant="outline" disabled={!changed} onClick={() => onResize(w, h)}>
            Apply size
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">Changing size rescales the layout proportionally and keeps it inside the print area.</p>
      </Section>
      <Section title="Background">
        <ColorField value={background} onChange={setBackground} label="Background colour" />
      </Section>
      {ctx && (
        <Section title="Print spec">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px]">
            <dt className="text-ink-400">Bleed</dt>
            <dd className="text-right">{ctx.bleedMm} mm</dd>
            <dt className="text-ink-400">Safe margin</dt>
            <dd className="text-right">{ctx.safeMm} mm</dd>
            <dt className="text-ink-400">Shape</dt>
            <dd className="text-right capitalize">{ctx.shape === 'rounded' ? `rounded r${ctx.cornerRadiusMm}` : ctx.shape}</dd>
            <dt className="text-ink-400">Resolution</dt>
            <dd className="text-right">{ctx.dpi} DPI</dd>
            <dt className="text-ink-400">Type sizes</dt>
            <dd className="text-right">
              {ctx.minFontSizePt}-{ctx.maxFontSizePt} pt
            </dd>
          </dl>
          <p className="text-[11px] leading-relaxed text-muted-foreground">Text stays inside the green safe line; images and shapes may run to the red bleed line.</p>
        </Section>
      )}
      <Section title={`Pre-flight · ${elements.length} element${elements.length === 1 ? '' : 's'}`}>
        <IssueList issues={issues} onFix={ctx ? () => replace(elements.map((e) => constrainElement(e, ctx))) : undefined} />
      </Section>
    </div>
  );
}
