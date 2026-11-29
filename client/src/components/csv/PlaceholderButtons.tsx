/**
 * Insert {{placeholder}} tokens into the selected text element (at the caret) or as a new
 * text element. Tokens are later replaced per CSV row by the server's variable-data engine.
 */
import { useState } from 'react';
import { Braces, Plus } from 'lucide-react';
import { useDesigner } from '@/hooks/useDesignerStore';
import { createTextElement } from '@/utils/designElements';
import { toTokenName } from '@/utils/designText';
import { cn } from '@/lib/utils';

export function PlaceholderButtons({ tokens, className, allowCustom = true }: { tokens: string[]; className?: string; allowCustom?: boolean }) {
  const ctx = useDesigner((s) => s.ctx);
  const insertToken = useDesigner((s) => s.insertToken);
  const selectedIsText = useDesigner((s) => s.elements.find((e) => e.id === s.selectedId)?.type === 'text');
  const [custom, setCustom] = useState('');

  const insert = (t: string) => {
    if (!ctx) return;
    insertToken(t, () => createTextElement(ctx, 'token', `{{${t}}}`));
  };

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex flex-wrap gap-1.5">
        {tokens.map((t) => (
          <button
            key={t}
            type="button"
            onMouseDown={(e) => e.preventDefault() /* keep textarea caret */}
            onClick={() => insert(t)}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-copper/40 bg-copper-100/50 px-2 font-mono text-[11px] font-medium text-copper-700 transition-colors hover:border-copper hover:bg-copper-100"
            title={selectedIsText ? `Insert {{${t}}} at the cursor` : `Add a text element containing {{${t}}}`}
          >
            <Braces className="h-3 w-3" />
            {t}
          </button>
        ))}
      </div>
      {allowCustom && (
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const t = toTokenName(custom);
            if (t) insert(t);
            setCustom('');
          }}
        >
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="custom_field"
            className="h-7 min-w-0 flex-1 rounded-md border border-input bg-card px-2 font-mono text-[11px] outline-none focus:ring-2 focus:ring-ring"
            aria-label="Custom placeholder name"
          />
          <button type="submit" className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium hover:bg-muted" disabled={!toTokenName(custom)}>
            <Plus className="h-3 w-3" /> Token
          </button>
        </form>
      )}
      <p className="text-[11px] text-muted-foreground">{selectedIsText ? 'Inserted at the cursor in the selected text.' : 'Select a text element to insert into it, or a new text element is added.'}</p>
    </div>
  );
}
