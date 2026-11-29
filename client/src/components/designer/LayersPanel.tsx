/** Layer list (top of stack first) with select, lock, reorder (drag or buttons) and delete. */
import { useState } from 'react';
import { Circle, GripVertical, Image as ImageIcon, Lock, Square, Trash2, Type, Unlock } from 'lucide-react';
import type { DesignElement } from '@/types/api';
import { useDesigner } from '@/hooks/useDesignerStore';
import { elementLabel } from '@/utils/designElements';
import { cn } from '@/lib/utils';

function TypeIcon({ el }: { el: DesignElement }) {
  if (el.type === 'text') return <Type className="h-3.5 w-3.5" />;
  if (el.type === 'image') return <ImageIcon className="h-3.5 w-3.5" />;
  return el.shape === 'ellipse' ? <Circle className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />;
}

export function LayersPanel({ issuesByElement, onPicked }: { issuesByElement: Record<string, 'error' | 'warning'>; onPicked?: () => void }) {
  const elements = useDesigner((s) => s.elements);
  const selectedId = useDesigner((s) => s.selectedId);
  const select = useDesigner((s) => s.select);
  const toggleLock = useDesigner((s) => s.toggleLock);
  const remove = useDesigner((s) => s.removeElement);
  const moveLayer = useDesigner((s) => s.moveLayer);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  if (!elements.length) return <p className="px-4 py-6 text-center text-xs text-muted-foreground">No layers yet. Add text, a shape or an image.</p>;

  // display top-most first; indices below are store indices
  const rows = elements.map((el, i) => ({ el, i })).reverse();
  return (
    <ul className="space-y-0.5 p-2" aria-label="Layers">
      {rows.map(({ el, i }) => {
        const issue = issuesByElement[el.id];
        return (
          <li
            key={el.id}
            draggable
            onDragStart={() => setDragFrom(i)}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(i);
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setDragOver(null);
            }}
            onDrop={() => {
              if (dragFrom != null) moveLayer(dragFrom, i);
              setDragFrom(null);
              setDragOver(null);
            }}
            className={cn(
              'group flex h-10 items-center gap-1.5 rounded-md border border-transparent px-1.5 text-xs transition-colors',
              selectedId === el.id ? 'border-copper/50 bg-copper-100/60' : 'hover:bg-muted',
              dragOver === i && dragFrom !== i && 'border-dashed border-copper',
            )}
          >
            <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-ink-300" />
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
              onClick={() => {
                select(el.id);
                onPicked?.();
              }}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-card text-ink-600 ring-1 ring-border">
                <TypeIcon el={el} />
              </span>
              <span className={cn('truncate', el.locked && 'text-ink-400')}>{elementLabel(el)}</span>
              {issue && <span className={cn('ml-auto h-2 w-2 shrink-0 rounded-full', issue === 'error' ? 'bg-red-500' : 'bg-amber-500')} title={issue === 'error' ? 'Print-area error' : 'Warning'} />}
            </button>
            <button type="button" onClick={() => toggleLock(el.id)} className={cn('rounded p-1 text-ink-400 hover:bg-card hover:text-ink', !el.locked && 'opacity-60 sm:opacity-0 sm:group-hover:opacity-100')} aria-label={el.locked ? 'Unlock layer' : 'Lock layer'}>
              {el.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            </button>
            <button type="button" disabled={el.locked} onClick={() => remove(el.id)} className="rounded p-1 text-ink-400 opacity-60 hover:bg-card hover:text-red-700 disabled:opacity-20 sm:opacity-0 sm:group-hover:opacity-100" aria-label="Delete layer">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
