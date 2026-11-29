/**
 * Right-hand inspector. With a selection: arrange (mm geometry, rotation, opacity, z-order,
 * lock / duplicate / delete) + type-specific properties. Without: document settings.
 */
import { ArrowDown, ArrowUp, ChevronsDown, ChevronsUp, Copy, Lock, RotateCcw, Trash2, Unlock } from 'lucide-react';
import type { ArtworkFile, DesignElement, Product } from '@/types/api';
import { useDesigner, useSelectedElement } from '@/hooks/useDesignerStore';
import { allowedBoxFor, type PrintContext } from '@/utils/designMath';
import { elementLabel } from '@/utils/designElements';
import { effectiveDpi, type DesignIssue } from '@/utils/designValidation';
import { ArtworkUploader, UploadedFileCard } from '@/components/upload/ArtworkUploader';
import { useSeedAsset } from '@/hooks/useDesignerAssets';
import { ColorField, IconButton, NumberField, Row, Section, Segmented } from './controls';
import { TextProperties } from './TextProperties';
import { DocumentProperties } from './DocumentProperties';
import { IssueList } from './IssueList';

export interface PropertiesPanelProps {
  product: Product;
  assets: Record<string, ArtworkFile | undefined>;
  issues: DesignIssue[];
  tokens?: string[];
  fontsTick: number;
  onResizeDocument: (w: number, h: number) => void;
}

function ArrangeSection({ el, ctx }: { el: DesignElement; ctx: PrintContext }) {
  const update = useDesigner((s) => s.updateElement);
  const reorder = useDesigner((s) => s.reorder);
  const remove = useDesigner((s) => s.removeElement);
  const duplicate = useDesigner((s) => s.duplicateSelected);
  const toggleLock = useDesigner((s) => s.toggleLock);
  const set = (p: Partial<DesignElement>) => update(el.id, p);
  const box = allowedBoxFor(el.type, ctx);
  const dis = !!el.locked;

  return (
    <Section
      title={el.type === 'text' ? 'Arrange · safe area' : 'Arrange · bleed area'}
      actions={
        <div className="flex items-center">
          <IconButton label={el.locked ? 'Unlock' : 'Lock'} onClick={() => toggleLock(el.id)} active={el.locked}>
            {el.locked ? <Lock /> : <Unlock />}
          </IconButton>
          <IconButton label="Duplicate (Ctrl+D)" onClick={duplicate}>
            <Copy />
          </IconButton>
          <IconButton label="Delete (Del)" onClick={() => remove(el.id)} disabled={dis} className="hover:text-red-700">
            <Trash2 />
          </IconButton>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-1.5">
        <NumberField label="X" ariaLabel="X position from trim left (mm)" unit="mm" value={el.x} onChange={(v) => set({ x: v })} disabled={dis} />
        <NumberField label="Y" ariaLabel="Y position from trim top (mm)" unit="mm" value={el.y} onChange={(v) => set({ y: v })} disabled={dis} />
        <NumberField label="W" ariaLabel="Width (mm)" unit="mm" value={el.width} min={1} onChange={(v) => set(el.type === 'image' && el.imageFit !== 'stretch' ? { width: v, height: (el.height * v) / el.width } : { width: v })} disabled={dis} />
        <NumberField label="H" ariaLabel="Height (mm)" unit="mm" value={el.height} min={1} onChange={(v) => set(el.type === 'image' && el.imageFit !== 'stretch' ? { height: v, width: (el.width * v) / el.height } : { height: v })} disabled={dis} />
        <NumberField label="Rot" ariaLabel="Rotation (degrees)" unit="°" value={el.rotation} step={1} min={-360} max={360} onChange={(v) => set({ rotation: v })} disabled={dis} />
        <NumberField label="Opac" ariaLabel="Opacity (%)" unit="%" value={Math.round((el.opacity ?? 1) * 100)} step={5} min={0} max={100} precision={0} onChange={(v) => set({ opacity: v / 100 })} disabled={dis} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center">
          <IconButton label="Bring to front" onClick={() => reorder(el.id, 'top')}>
            <ChevronsUp />
          </IconButton>
          <IconButton label="Bring forward" onClick={() => reorder(el.id, 'up')}>
            <ArrowUp />
          </IconButton>
          <IconButton label="Send backward" onClick={() => reorder(el.id, 'down')}>
            <ArrowDown />
          </IconButton>
          <IconButton label="Send to back" onClick={() => reorder(el.id, 'bottom')}>
            <ChevronsDown />
          </IconButton>
          <IconButton label="Reset rotation" onClick={() => set({ rotation: 0 })} disabled={dis || !el.rotation}>
            <RotateCcw />
          </IconButton>
        </div>
        <button type="button" onClick={() => set({ x: (ctx.widthMm - el.width) / 2, y: (ctx.heightMm - el.height) / 2 })} disabled={dis} className="rounded-md px-2 py-1 text-[11px] font-medium text-ink-600 hover:bg-muted disabled:opacity-40">
          Centre on trim
        </button>
      </div>
      <p className="font-mono text-[10px] leading-relaxed text-ink-400">
        Limits X {box.x.toFixed(1)}…{(box.x + box.width).toFixed(1)} · Y {box.y.toFixed(1)}…{(box.y + box.height).toFixed(1)} mm (rotated box)
      </p>
    </Section>
  );
}

function ImageProperties({ el, ctx, asset }: { el: DesignElement; ctx: PrintContext; asset?: ArtworkFile }) {
  const update = useDesigner((s) => s.updateElement);
  const seed = useSeedAsset();
  const dpi = asset ? effectiveDpi(el, asset) : null;
  return (
    <Section title="Image">
      {asset ? <UploadedFileCard file={asset} dense /> : <p className="text-xs text-muted-foreground">Loading artwork details…</p>}
      <Row label="Fit">
        <Segmented
          value={el.imageFit ?? 'contain'}
          onChange={(v) => update(el.id, { imageFit: v })}
          options={[
            { value: 'contain' as const, label: 'Contain' },
            { value: 'cover' as const, label: 'Cover' },
            { value: 'stretch' as const, label: 'Stretch' },
          ]}
        />
      </Row>
      {dpi != null && (
        <div className={`rounded-md px-2.5 py-1.5 font-mono text-[10px] ${dpi < ctx.dpi * 0.5 ? 'bg-amber-50 text-amber-800' : 'bg-paper-50 text-ink-600'}`}>
          Effective resolution ≈ {dpi} DPI · target {ctx.dpi} DPI
        </div>
      )}
      {asset && !asset.preview.supported && <p className="text-[11px] text-ink-600">{asset.preview.note ?? 'Vector artwork is placed in the print file at full quality; the canvas shows a placeholder.'}</p>}
      <div>
        <p className="mb-1.5 text-[11px] text-ink-600">Replace artwork</p>
        <ArtworkUploader
          compact
          purpose="design-asset"
          onUploaded={(f) => {
            seed(f);
            update(el.id, { artworkFile: f._id, name: f.originalName.slice(0, 80) });
          }}
        />
      </div>
    </Section>
  );
}

function ShapeProperties({ el }: { el: DesignElement }) {
  const update = useDesigner((s) => s.updateElement);
  const set = (p: Partial<DesignElement>) => update(el.id, p);
  return (
    <Section title="Shape">
      <Segmented
        value={el.shape ?? 'rect'}
        onChange={(v) => set({ shape: v })}
        options={[
          { value: 'rect' as const, label: 'Rectangle' },
          { value: 'ellipse' as const, label: 'Ellipse' },
        ]}
      />
      <div>
        <p className="mb-1 text-[11px] text-ink-600">Fill</p>
        <ColorField value={el.fill} onChange={(v) => set({ fill: v })} allowNone label="Fill colour" />
      </div>
      <div>
        <p className="mb-1 text-[11px] text-ink-600">Stroke</p>
        <ColorField value={el.stroke} onChange={(v) => set({ stroke: v, strokeWidth: el.strokeWidth || 0.5 })} label="Stroke colour" />
      </div>
      <div className="flex gap-1.5">
        <NumberField label="Stroke" unit="mm" value={el.strokeWidth ?? 0} step={0.1} min={0} max={50} precision={2} onChange={(v) => set({ strokeWidth: v })} />
        {(el.shape ?? 'rect') === 'rect' && <NumberField label="Radius" unit="mm" value={el.cornerRadius ?? 0} step={0.5} min={0} max={Math.min(el.width, el.height) / 2} onChange={(v) => set({ cornerRadius: v })} />}
      </div>
    </Section>
  );
}

export function PropertiesPanel({ product, assets, issues, tokens, fontsTick, onResizeDocument }: PropertiesPanelProps) {
  const ctx = useDesigner((s) => s.ctx);
  const el = useSelectedElement();
  if (!ctx) return null;
  if (!el) return <DocumentProperties product={product} issues={issues} onResize={onResizeDocument} />;
  const own = issues.filter((i) => i.elementId === el.id);
  return (
    <div>
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="eyebrow">{el.type}</p>
          <p className="truncate font-display text-sm font-semibold">{elementLabel(el)}</p>
        </div>
      </div>
      {own.length > 0 && (
        <div className="border-b px-4 py-3">
          <IssueList issues={own} compact />
        </div>
      )}
      <ArrangeSection el={el} ctx={ctx} />
      {el.type === 'text' && <TextProperties el={el} ctx={ctx} tokens={tokens} fontsTick={fontsTick} />}
      {el.type === 'image' && <ImageProperties el={el} ctx={ctx} asset={el.artworkFile ? assets[el.artworkFile] : undefined} />}
      {el.type === 'shape' && <ShapeProperties el={el} />}
    </div>
  );
}
