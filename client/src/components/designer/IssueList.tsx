/** Validation issues (client mirror + server 422 details); click to select the element. */
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { useDesigner } from '@/hooks/useDesignerStore';
import type { DesignIssue } from '@/utils/designValidation';
import { cn } from '@/lib/utils';

export function IssueList({ issues, compact, onFix, onPick }: { issues: DesignIssue[]; compact?: boolean; onFix?: () => void; onPick?: (elementId: string) => void }) {
  const storeSelect = useDesigner((s) => s.select);
  const select = onPick ?? storeSelect;
  if (!issues.length)
    return (
      <p className="flex items-center gap-1.5 text-xs text-forest">
        <CheckCircle2 className="h-3.5 w-3.5" /> All elements are inside the print area.
      </p>
    );
  const hasErrors = issues.some((i) => i.severity === 'error');
  return (
    <div className="space-y-1.5">
      <ul className="space-y-1">
        {issues.map((i, k) => (
          <li key={`${i.code}-${i.elementId ?? 'doc'}-${k}`}>
            <button
              type="button"
              disabled={!i.elementId || compact}
              onClick={() => i.elementId && select(i.elementId)}
              className={cn(
                'flex w-full items-start gap-1.5 rounded-md px-2 py-1.5 text-left text-[11px] leading-snug',
                i.severity === 'error' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-800',
                i.elementId && !compact && 'hover:ring-1 hover:ring-current/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              )}
              title={i.elementId && !compact ? 'Select this element' : undefined}
            >
              {i.severity === 'error' ? <XCircle className="mt-px h-3 w-3 shrink-0" /> : <AlertTriangle className="mt-px h-3 w-3 shrink-0" />}
              <span className="flex-1">
                {i.message}
                {i.source === 'server' && <span className="ml-1 font-mono text-[9px] uppercase opacity-70">server</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {onFix && hasErrors && (
        <button type="button" onClick={onFix} className="text-[11px] font-semibold text-copper-700 underline-offset-2 hover:underline">
          Move & resize everything into the print area
        </button>
      )}
    </div>
  );
}
