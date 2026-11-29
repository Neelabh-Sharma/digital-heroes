/**
 * Designer keyboard shortcuts. Ignored while typing in inputs / textareas / selects.
 *   Delete / Backspace  remove selected      Ctrl/Cmd+Z  undo      Ctrl/Cmd+Shift+Z or Ctrl+Y  redo
 *   Ctrl/Cmd+D          duplicate            Arrows      nudge 0.5mm (Shift = 5mm)
 *   Escape              deselect             Ctrl/Cmd+S  save (handled via onSave)
 */
import { useEffect } from 'react';
import { useDesigner } from './useDesignerStore';

const NUDGE_MM = 0.5;

function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable || el.getAttribute('role') === 'combobox';
}

export function useDesignerKeyboard({ enabled, onSave }: { enabled: boolean; onSave?: () => void }) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 's') {
        e.preventDefault();
        onSave?.();
        return;
      }
      if (isTyping(e.target)) return;
      const s = useDesigner.getState();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        s.redo();
        return;
      }
      if (mod && key === 'd') {
        e.preventDefault();
        s.duplicateSelected();
        return;
      }
      if (!s.selectedId) return;
      const selected = s.elements.find((x) => x.id === s.selectedId);
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (selected && !selected.locked) s.removeElement(selected.id);
        return;
      }
      if (e.key === 'Escape') {
        s.select(null);
        return;
      }
      const step = e.shiftKey ? NUDGE_MM * 10 : NUDGE_MM;
      const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const m = moves[e.key];
      if (m) {
        e.preventDefault();
        s.nudge(m[0], m[1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, onSave]);
}
