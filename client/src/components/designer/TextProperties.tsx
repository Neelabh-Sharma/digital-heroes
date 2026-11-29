/**
 * Text inspector: content (textarea editor), typeface, size, colour, alignment, spacing,
 * case and the shrink-to-fit rule with min/max sizes clamped to the product's limits.
 */
import { useEffect, useMemo, useRef } from 'react';
import { AlignCenter, AlignLeft, AlignRight, AlertTriangle, ArrowDownToLine, ArrowUpToLine, FoldVertical } from 'lucide-react';
import type { DesignElement } from '@/types/api';
import { useDesigner } from '@/hooks/useDesignerStore';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/misc';
import { Textarea } from '@/components/ui/input';
import { allowedFontsFor, fontSupportsWeight, resolveTextFit } from '@/utils/designText';
import type { PrintContext } from '@/utils/designMath';
import { PlaceholderButtons } from '@/components/csv/PlaceholderButtons';
import { ColorField, NumberField, Row, Section, Segmented } from './controls';

export function TextProperties({ el, ctx, tokens, fontsTick }: { el: DesignElement; ctx: PrintContext; tokens?: string[]; fontsTick: number }) {
  const update = useDesigner((s) => s.updateElement);
  const setCaret = useDesigner((s) => s.setCaret);
  const focusTick = useDesigner((s) => s.focusTextTick);
  const caret = useDesigner((s) => s.caret);
  const previewVars = useDesigner((s) => s.previewVars);
  const ta = useRef<HTMLTextAreaElement>(null);
  const set = (patch: Partial<DesignElement>) => update(el.id, patch);
  const fonts = allowedFontsFor(ctx);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fit = useMemo(() => resolveTextFit(el, ctx, previewVars), [el, ctx, previewVars, fontsTick]);

  // double-click on canvas -> focus the editor
  useEffect(() => {
    if (focusTick && ta.current) {
      ta.current.focus();
      ta.current.select();
    }
  }, [focusTick]);
  // restore caret after token insertion
  useEffect(() => {
    if (caret && caret.id === el.id && ta.current && document.activeElement === ta.current) ta.current.setSelectionRange(caret.start, caret.end);
  }, [caret, el.id, el.text]);

  const trackCaret = () => ta.current && setCaret({ id: el.id, start: ta.current.selectionStart, end: ta.current.selectionEnd });
  const lo = ctx.minFontSizePt;
  const hi = ctx.maxFontSizePt;

  return (
    <>
      <Section title="Text">
        <Textarea
          ref={ta}
          value={el.text ?? ''}
          onChange={(e) => {
            set({ text: e.target.value.slice(0, 2000) });
            setCaret({ id: el.id, start: e.target.selectionStart, end: e.target.selectionEnd });
          }}
          onSelect={trackCaret}
          onKeyUp={trackCaret}
          onClick={trackCaret}
          rows={3}
          className="min-h-[72px] resize-y font-mono text-xs leading-relaxed"
          aria-label="Text content"
          placeholder="Type text. Enter = new line."
        />
        {tokens && tokens.length > 0 && <PlaceholderButtons tokens={tokens} allowCustom />}
      </Section>

      <Section title="Typeface">
        <Select value={el.fontFamily} onValueChange={(v) => set({ fontFamily: v, fontWeight: fontSupportsWeight(v, el.fontWeight ?? 400) ? el.fontWeight : 400 })}>
          <SelectTrigger className="h-9" aria-label="Font family">
            <SelectValue placeholder="Font" />
          </SelectTrigger>
          <SelectContent>
            {fonts.map((f) => (
              <SelectItem key={f.family} value={f.family}>
                <span style={{ fontFamily: `"${f.family}"` }} className="text-[15px]">
                  {f.family}
                </span>
                <span className="ml-2 font-mono text-[10px] text-ink-400">{f.note}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex gap-1.5">
          <Segmented
            className="w-[120px] shrink-0"
            value={el.fontWeight ?? 400}
            onChange={(v) => set({ fontWeight: v })}
            options={[
              { value: 400 as const, label: 'Regular' },
              { value: 700 as const, label: 'Bold', disabled: !fontSupportsWeight(el.fontFamily, 700) },
            ]}
          />
          <NumberField value={el.fontSize} onChange={(v) => set({ fontSize: v })} unit="pt" step={0.5} min={lo} max={hi} label="Size" ariaLabel="Type size (pt)" />
        </div>
        <p className="font-mono text-[10px] text-ink-400">
          Allowed {lo}-{hi} pt{el.fit === 'shrink' && Math.abs(fit.sizePt - (el.fontSize ?? 0)) > 0.01 ? ` · drawn at ${fit.sizePt} pt` : ''}
        </p>
        <ColorField value={el.fill} onChange={(v) => set({ fill: v })} label="Text colour" />
      </Section>

      <Section title="Layout">
        <div className="flex gap-1.5">
          <Segmented
            value={el.align ?? 'left'}
            onChange={(v) => set({ align: v })}
            options={[
              { value: 'left' as const, label: <AlignLeft />, title: 'Align left' },
              { value: 'center' as const, label: <AlignCenter />, title: 'Align centre' },
              { value: 'right' as const, label: <AlignRight />, title: 'Align right' },
            ]}
          />
          <Segmented
            value={el.verticalAlign ?? 'top'}
            onChange={(v) => set({ verticalAlign: v })}
            options={[
              { value: 'top' as const, label: <ArrowUpToLine />, title: 'Top' },
              { value: 'middle' as const, label: <FoldVertical />, title: 'Middle' },
              { value: 'bottom' as const, label: <ArrowDownToLine />, title: 'Bottom' },
            ]}
          />
        </div>
        <div className="flex gap-1.5">
          <NumberField value={el.letterSpacing ?? 0} onChange={(v) => set({ letterSpacing: v })} unit="pt" step={0.1} min={-20} max={100} label="Track" ariaLabel="Letter spacing (pt)" />
          <NumberField value={el.lineHeight ?? 1.2} onChange={(v) => set({ lineHeight: v })} unit="×" step={0.05} min={0.6} max={4} precision={2} label="Lead" ariaLabel="Line height (multiple of type size)" />
        </div>
        <Row label="Uppercase">
          <Switch checked={el.textTransform === 'uppercase'} onCheckedChange={(c) => set({ textTransform: c ? 'uppercase' : 'none' })} aria-label="Uppercase" />
        </Row>
      </Section>

      <Section title="Fit">
        <Segmented
          value={el.fit ?? 'none'}
          onChange={(v) => set({ fit: v, minFontSize: el.minFontSize ?? lo, maxFontSize: el.maxFontSize ?? Math.min(hi, Math.max(el.fontSize ?? lo, lo)) })}
          options={[
            { value: 'none' as const, label: 'Fixed size' },
            { value: 'shrink' as const, label: 'Shrink to fit' },
          ]}
        />
        {el.fit === 'shrink' && (
          <div className="flex gap-1.5">
            <NumberField value={el.minFontSize ?? lo} onChange={(v) => set({ minFontSize: Math.min(v, el.maxFontSize ?? hi) })} unit="pt" min={lo} max={hi} label="Min" />
            <NumberField value={el.maxFontSize ?? hi} onChange={(v) => set({ maxFontSize: Math.max(v, el.minFontSize ?? lo) })} unit="pt" min={lo} max={hi} label="Max" />
          </div>
        )}
        <div className="flex items-center justify-between rounded-md bg-paper-50 px-2.5 py-1.5 font-mono text-[10px] tabular-nums text-ink-600">
          <span>Drawn {fit.sizePt} pt</span>
          <span>
            {fit.width.toFixed(1)}×{fit.height.toFixed(1)} / {el.width.toFixed(1)}×{el.height.toFixed(1)} mm
          </span>
        </div>
        {fit.overflow && (
          <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            {el.fit === 'shrink' ? `Text does not fit even at the ${fit.sizePt} pt minimum. Enlarge the box or shorten the text.` : 'Text is larger than its box. Enable shrink-to-fit or enlarge the box.'}
          </p>
        )}
      </Section>
    </>
  );
}
