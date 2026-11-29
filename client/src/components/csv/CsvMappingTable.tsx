/**
 * Placeholder -> CSV column mapping (pre-filled from the server's suggestedMapping), the unique
 * column used for duplicate detection, and which placeholders must have a value.
 * Mapping shape sent to PATCH /csv/jobs/:id/mapping: { [placeholder]: columnName }.
 */
import { ArrowRight } from 'lucide-react';
import type { CsvJob } from '@/types/api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/misc';

export interface MappingDraft {
  mapping: Record<string, string>;
  uniqueColumn?: string;
  requiredPlaceholders: string[];
}

const NONE = '__none';

export function initialMappingDraft(job: CsvJob): MappingDraft {
  const base = Object.keys(job.mapping ?? {}).length ? job.mapping : job.suggestedMapping ?? {};
  const mapping: Record<string, string> = {};
  for (const p of job.placeholders) {
    const col = base[p] ?? job.columns.find((c) => c.trim().toLowerCase() === p.toLowerCase());
    if (col && job.columns.includes(col)) mapping[p] = col;
  }
  return {
    mapping,
    uniqueColumn: job.uniqueColumn ?? (job.columns.find((c) => /^(bib|number|no|id|race_?no)$/i.test(c.trim())) || undefined),
    requiredPlaceholders: job.requiredPlaceholders?.length ? job.requiredPlaceholders : [...job.placeholders],
  };
}

export function CsvMappingTable({ job, draft, onChange }: { job: CsvJob; draft: MappingDraft; onChange: (d: MappingDraft) => void }) {
  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full text-xs">
          <thead className="bg-paper-50">
            <tr className="border-b">
              <th className="px-2.5 py-2 text-left font-mono text-[10px] font-medium uppercase tracking-wider text-ink-400">Placeholder</th>
              <th className="w-4" />
              <th className="px-2.5 py-2 text-left font-mono text-[10px] font-medium uppercase tracking-wider text-ink-400">CSV column</th>
              <th className="px-2 py-2 text-center font-mono text-[10px] font-medium uppercase tracking-wider text-ink-400" title="Row is invalid when empty">
                Req.
              </th>
            </tr>
          </thead>
          <tbody>
            {job.placeholders.map((p) => (
              <tr key={p} className="border-b last:border-0">
                <td className="px-2.5 py-1.5">
                  <code className="rounded bg-copper-100/60 px-1.5 py-0.5 font-mono text-[11px] text-copper-700">{`{{${p}}}`}</code>
                </td>
                <td className="text-ink-300">
                  <ArrowRight className="h-3 w-3" />
                </td>
                <td className="px-2.5 py-1.5">
                  <Select
                    value={draft.mapping[p] ?? NONE}
                    onValueChange={(v) => {
                      const mapping = { ...draft.mapping };
                      if (v === NONE) delete mapping[p];
                      else mapping[p] = v;
                      onChange({ ...draft, mapping });
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs" aria-label={`Column for ${p}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Not mapped</SelectItem>
                      {job.columns.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </td>
                <td className="px-2 py-1.5 text-center">
                  <Checkbox
                    checked={draft.requiredPlaceholders.includes(p)}
                    onCheckedChange={(c) =>
                      onChange({ ...draft, requiredPlaceholders: c ? [...draft.requiredPlaceholders, p] : draft.requiredPlaceholders.filter((x) => x !== p) })
                    }
                    aria-label={`${p} required`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-1">
        <p className="text-[11px] text-ink-600">Unique column (duplicates flagged)</p>
        <Select value={draft.uniqueColumn ?? NONE} onValueChange={(v) => onChange({ ...draft, uniqueColumn: v === NONE ? undefined : v })}>
          <SelectTrigger className="h-8 text-xs" aria-label="Unique column">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No uniqueness check</SelectItem>
            {job.columns.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
