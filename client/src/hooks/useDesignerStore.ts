/**
 * Designer document store (Zustand).
 *
 * - The document is { name, widthMm, heightMm, background, elements }; array order == z-order.
 * - Every geometry/typography mutation goes through `constrainElement` so print-area rules
 *   (text in safe box, images/shapes in bleed box, font limits) hold for interactive edits.
 * - Undo/redo: mutations open a "pending" snapshot of the state *before* the burst of changes;
 *   it is committed to the history after HISTORY_DEBOUNCE_MS of quiet (so a drag = one step).
 */
import { create } from 'zustand';
import type { DesignElement } from '@/types/api';
import { constrainElement, scaleElementsToSize, type PrintContext } from '@/utils/designMath';
import { duplicateElement } from '@/utils/designElements';
import type { DesignIssue } from '@/utils/designValidation';

export interface DocSnapshot {
  name: string;
  widthMm: number;
  heightMm: number;
  background: string;
  elements: DesignElement[];
}

const HISTORY_LIMIT = 100;
const HISTORY_DEBOUNCE_MS = 350;

interface DesignerState extends DocSnapshot {
  ctx: PrintContext | null;
  designId?: string;
  templateId?: string;
  version?: number;
  selectedId: string | null;
  dirty: boolean;
  past: DocSnapshot[];
  future: DocSnapshot[];
  pending: DocSnapshot | null;
  /** issues returned by the server on the last save (cleared per element on edit) */
  serverIssues: DesignIssue[];
  /** CSV row values drawn on the canvas instead of {{tokens}} (variable-data preview) */
  previewVars: Record<string, string> | null;
  /** bumped to ask the properties panel to focus the text editor */
  focusTextTick: number;
  /** last caret position in the text editor, used for token insertion */
  caret: { id: string; start: number; end: number } | null;

  load: (p: { ctx: PrintContext; doc: DocSnapshot; designId?: string; templateId?: string; version?: number; dirty?: boolean }) => void;
  setName: (name: string) => void;
  setBackground: (c: string) => void;
  resizeDocument: (ctx: PrintContext) => void;
  addElement: (el: DesignElement) => void;
  updateElement: (id: string, patch: Partial<DesignElement>, opts?: { constrain?: boolean }) => void;
  replaceElements: (els: DesignElement[]) => void;
  removeElement: (id: string) => void;
  duplicateSelected: () => void;
  reorder: (id: string, dir: 'up' | 'down' | 'top' | 'bottom') => void;
  moveLayer: (fromIndex: number, toIndex: number) => void;
  toggleLock: (id: string) => void;
  select: (id: string | null) => void;
  nudge: (dx: number, dy: number) => void;
  undo: () => void;
  redo: () => void;
  markSaved: (p: { designId: string; version?: number }) => void;
  setServerIssues: (i: DesignIssue[]) => void;
  setPreviewVars: (v: Record<string, string> | null) => void;
  requestTextFocus: () => void;
  setCaret: (c: DesignerState['caret']) => void;
  insertToken: (token: string, makeText: () => DesignElement) => void;
}

let historyTimer: ReturnType<typeof setTimeout> | null = null;

const snap = (s: DocSnapshot): DocSnapshot => ({ name: s.name, widthMm: s.widthMm, heightMm: s.heightMm, background: s.background, elements: s.elements });

export const useDesigner = create<DesignerState>((set, get) => {
  /** Record the pre-mutation state (once per burst) and schedule committing it. */
  const beginChange = () => {
    const s = get();
    if (!s.pending) set({ pending: snap(s) });
    if (historyTimer) clearTimeout(historyTimer);
    historyTimer = setTimeout(flushHistory, HISTORY_DEBOUNCE_MS);
  };
  const flushHistory = () => {
    historyTimer = null;
    const { pending, past } = get();
    if (!pending) return;
    set({ pending: null, past: [...past, pending].slice(-HISTORY_LIMIT), future: [] });
  };
  /** Apply a document mutation with history + dirty tracking. */
  const mutate = (fn: (s: DesignerState) => Partial<DesignerState>) => {
    beginChange();
    set((s) => ({ ...fn(s), dirty: true }));
  };
  const clearIssuesFor = (issues: DesignIssue[], id: string) => issues.filter((i) => i.elementId !== id);

  return {
    ctx: null,
    name: 'Untitled design',
    widthMm: 100,
    heightMm: 100,
    background: '#FFFFFF',
    elements: [],
    selectedId: null,
    dirty: false,
    past: [],
    future: [],
    pending: null,
    serverIssues: [],
    previewVars: null,
    focusTextTick: 0,
    caret: null,

    load: ({ ctx, doc, designId, templateId, version, dirty }) => {
      if (historyTimer) clearTimeout(historyTimer);
      set({ ctx, ...snap(doc), designId, templateId, version, selectedId: null, dirty: !!dirty, past: [], future: [], pending: null, serverIssues: [], previewVars: null, caret: null });
    },
    setName: (name) => mutate(() => ({ name: name.slice(0, 120) })),
    setBackground: (background) => mutate(() => ({ background })),
    resizeDocument: (ctx) =>
      mutate((s) => ({ ctx, widthMm: ctx.widthMm, heightMm: ctx.heightMm, elements: scaleElementsToSize(s.elements, { widthMm: s.widthMm, heightMm: s.heightMm }, ctx) })),
    addElement: (el) => mutate((s) => ({ elements: [...s.elements, el], selectedId: el.id })),
    updateElement: (id, patch, opts) =>
      mutate((s) => ({
        elements: s.elements.map((el) => {
          if (el.id !== id) return el;
          const next = { ...el, ...patch };
          return opts?.constrain === false || !s.ctx ? next : constrainElement(next, s.ctx);
        }),
        serverIssues: clearIssuesFor(s.serverIssues, id),
      })),
    replaceElements: (elements) => mutate(() => ({ elements, serverIssues: [] })),
    removeElement: (id) =>
      mutate((s) => ({ elements: s.elements.filter((e) => e.id !== id), selectedId: s.selectedId === id ? null : s.selectedId, serverIssues: clearIssuesFor(s.serverIssues, id) })),
    duplicateSelected: () => {
      const { selectedId, elements, ctx } = get();
      const el = elements.find((e) => e.id === selectedId);
      if (!el || !ctx) return;
      const copy = duplicateElement(el, ctx);
      const idx = elements.indexOf(el);
      mutate(() => ({ elements: [...elements.slice(0, idx + 1), copy, ...elements.slice(idx + 1)], selectedId: copy.id }));
    },
    reorder: (id, dir) => {
      const els = [...get().elements];
      const i = els.findIndex((e) => e.id === id);
      if (i < 0) return;
      const to = dir === 'top' ? els.length - 1 : dir === 'bottom' ? 0 : dir === 'up' ? Math.min(els.length - 1, i + 1) : Math.max(0, i - 1);
      if (to === i) return;
      const [el] = els.splice(i, 1);
      els.splice(to, 0, el);
      mutate(() => ({ elements: els }));
    },
    moveLayer: (from, to) => {
      const els = [...get().elements];
      if (from === to || from < 0 || to < 0 || from >= els.length || to >= els.length) return;
      const [el] = els.splice(from, 1);
      els.splice(to, 0, el);
      mutate(() => ({ elements: els }));
    },
    toggleLock: (id) => mutate((s) => ({ elements: s.elements.map((e) => (e.id === id ? { ...e, locked: !e.locked } : e)) })),
    select: (selectedId) => set({ selectedId }),
    nudge: (dx, dy) => {
      const { selectedId, elements } = get();
      const el = elements.find((e) => e.id === selectedId);
      if (!el || el.locked) return;
      get().updateElement(el.id, { x: el.x + dx, y: el.y + dy });
    },
    undo: () => {
      flushHistory();
      const s = get();
      const prev = s.past[s.past.length - 1];
      if (!prev) return;
      set({
        ...prev,
        ctx: s.ctx && (s.ctx.widthMm !== prev.widthMm || s.ctx.heightMm !== prev.heightMm) ? { ...s.ctx, widthMm: prev.widthMm, heightMm: prev.heightMm } : s.ctx,
        past: s.past.slice(0, -1),
        future: [snap(s), ...s.future].slice(0, HISTORY_LIMIT),
        dirty: true,
        selectedId: prev.elements.some((e) => e.id === s.selectedId) ? s.selectedId : null,
      });
    },
    redo: () => {
      flushHistory();
      const s = get();
      const next = s.future[0];
      if (!next) return;
      set({
        ...next,
        ctx: s.ctx && (s.ctx.widthMm !== next.widthMm || s.ctx.heightMm !== next.heightMm) ? { ...s.ctx, widthMm: next.widthMm, heightMm: next.heightMm } : s.ctx,
        past: [...s.past, snap(s)].slice(-HISTORY_LIMIT),
        future: s.future.slice(1),
        dirty: true,
        selectedId: next.elements.some((e) => e.id === s.selectedId) ? s.selectedId : null,
      });
    },
    markSaved: ({ designId, version }) => set({ designId, version, dirty: false, serverIssues: [] }),
    setServerIssues: (serverIssues) => set({ serverIssues }),
    setPreviewVars: (previewVars) => set({ previewVars }),
    requestTextFocus: () => set((s) => ({ focusTextTick: s.focusTextTick + 1 })),
    setCaret: (caret) => set({ caret }),
    insertToken: (token, makeText) => {
      const s = get();
      const tok = `{{${token}}}`;
      const el = s.elements.find((e) => e.id === s.selectedId);
      if (el && el.type === 'text') {
        const text = el.text ?? '';
        const c = s.caret && s.caret.id === el.id ? s.caret : { start: text.length, end: text.length };
        const next = text.slice(0, c.start) + tok + text.slice(c.end);
        get().updateElement(el.id, { text: next });
        set({ caret: { id: el.id, start: c.start + tok.length, end: c.start + tok.length } });
      } else {
        get().addElement(makeText());
      }
    },
  };
});

export const useSelectedElement = () => useDesigner((s) => s.elements.find((e) => e.id === s.selectedId) ?? null);
