/** Insert tools: text, shapes, uploaded images (+ the customer's recent design assets) and templates. */
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Circle, Heading, LayoutTemplate, PanelTop, Square, Type } from 'lucide-react';
import { getPage } from '@/services/api';
import type { ArtworkFile, TemplateSummary } from '@/types/api';
import { useDesigner } from '@/hooks/useDesignerStore';
import { useSeedAsset } from '@/hooks/useDesignerAssets';
import { createBleedBlock, createImageElement, createShapeElement, createTextElement } from '@/utils/designElements';
import { ArtworkUploader } from '@/components/upload/ArtworkUploader';
import { Section } from './controls';

function Tool({ icon, label, hint, onClick }: { icon: ReactNode; label: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex flex-col items-start gap-1 rounded-lg border bg-card p-2.5 text-left transition-colors hover:border-copper hover:bg-copper-100/30 [&_svg]:h-4 [&_svg]:w-4">
      <span className="text-copper">{icon}</span>
      <span className="text-xs font-semibold text-ink">{label}</span>
      <span className="text-[10px] leading-tight text-ink-400">{hint}</span>
    </button>
  );
}

export function InsertPanel({ templates, onPickTemplate, onInserted }: { templates: TemplateSummary[]; onPickTemplate: (id: string) => void; onInserted?: () => void }) {
  const ctx = useDesigner((s) => s.ctx);
  const add = useDesigner((s) => s.addElement);
  const seed = useSeedAsset();
  const recent = useQuery({
    queryKey: ['designer', 'uploads', 'design-asset'],
    queryFn: () => getPage<ArtworkFile>('/uploads', { purpose: 'design-asset', limit: 12 }),
    staleTime: 60_000,
  });
  if (!ctx) return null;
  const done = () => onInserted?.();
  const assets = (recent.data?.data ?? []).filter((f) => f.purpose === 'design-asset');

  return (
    <div>
      <Section title="Add">
        <div className="grid grid-cols-2 gap-1.5">
          <Tool icon={<Heading />} label="Heading" hint="Bold, shrink-to-fit" onClick={() => (add(createTextElement(ctx, 'heading')), done())} />
          <Tool icon={<Type />} label="Text" hint="Body text box" onClick={() => (add(createTextElement(ctx, 'body')), done())} />
          <Tool icon={<Square />} label="Rectangle" hint="Fill, stroke, radius" onClick={() => (add(createShapeElement(ctx, 'rect')), done())} />
          <Tool icon={<Circle />} label="Ellipse" hint="Fill & stroke" onClick={() => (add(createShapeElement(ctx, 'ellipse')), done())} />
          <Tool icon={<PanelTop />} label="Colour band" hint="Full-bleed block" onClick={() => (add(createBleedBlock(ctx, '#1F4D3A')), done())} />
        </div>
      </Section>
      <Section title="Image / logo">
        <ArtworkUploader
          compact
          purpose="design-asset"
          onUploaded={(f) => {
            seed(f);
            add(createImageElement(ctx, f));
            void recent.refetch();
            done();
          }}
        />
        {assets.length > 0 && (
          <div>
            <p className="mb-1.5 text-[11px] text-ink-600">Your recent uploads</p>
            <div className="grid grid-cols-4 gap-1.5">
              {assets.map((f) => (
                <button
                  key={f._id}
                  type="button"
                  title={f.originalName}
                  onClick={() => {
                    seed(f);
                    add(createImageElement(ctx, f));
                    done();
                  }}
                  className="flex aspect-square items-center justify-center overflow-hidden rounded-md border bg-paper-50 hover:border-copper"
                >
                  {f.preview.supported && f.previewUrl ? (
                    <img src={f.previewUrl} alt={f.originalName} className="h-full w-full object-contain" loading="lazy" />
                  ) : (
                    <span className="font-mono text-[9px] font-semibold uppercase text-ink-400">{f.kind}</span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </Section>
      {templates.length > 0 && (
        <Section title="Templates">
          <ul className="space-y-1.5">
            {templates.map((t) => (
              <li key={t._id}>
                <button type="button" onClick={() => onPickTemplate(t._id)} className="flex w-full items-center gap-2.5 rounded-lg border bg-card p-2 text-left hover:border-copper">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded bg-paper-50 text-ink-400">
                    {t.thumbnail ? <img src={t.thumbnail} alt="" className="h-full w-full object-cover" /> : <LayoutTemplate className="h-4 w-4" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold">{t.name}</span>
                    <span className="block font-mono text-[10px] text-ink-400">
                      {t.widthMm}×{t.heightMm} mm{t.placeholders.length ? ` · ${t.placeholders.map((p) => `{{${p}}}`).join(' ')}` : ''}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-muted-foreground">Templates are scaled to your size and kept inside the safe area.</p>
        </Section>
      )}
    </div>
  );
}
