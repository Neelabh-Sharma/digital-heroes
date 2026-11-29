import { Check, FileCheck2, Fingerprint, Lock, MessageSquare } from 'lucide-react';

/** Illustrative proof-approval card for the home page (static marketing visual, clearly labelled as an example). */
export function ProofShowcase() {
  return (
    <div className="relative mx-auto w-full max-w-md">
      <div className="absolute -left-4 -top-4 hidden h-full w-full rounded-2xl border border-paper/15 sm:block" aria-hidden />
      <div className="relative overflow-hidden rounded-2xl border border-paper/15 bg-ink-800 shadow-lift">
        <div className="flex items-center justify-between border-b border-paper/10 px-4 py-3">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-paper/60">Example proof · DH-24117 · line 1</span>
          <span className="rounded bg-copper/20 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-copper-500">v2</span>
        </div>
        <div className="grid-paper-dark p-5">
          <div className="relative mx-auto aspect-[3/2] w-4/5 rounded-md bg-paper shadow-lg">
            <div className="absolute inset-[6%] rounded-sm border border-dashed border-forest/50" aria-hidden />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-[9px] uppercase tracking-[0.3em] text-ink-400">Coastal 10K · 2026</span>
              <span className="font-display text-5xl font-bold leading-none text-ink">0427</span>
              <span className="mt-1 text-[11px] font-semibold uppercase tracking-widest text-copper">Priya S.</span>
            </div>
            <span className="absolute inset-0 flex items-center justify-center font-display text-4xl font-bold uppercase tracking-[0.3em] text-ink/[0.06]" aria-hidden>
              Proof
            </span>
          </div>
        </div>
        <ul className="space-y-2.5 border-t border-paper/10 px-4 py-4 text-[13px] text-paper/80">
          <li className="flex items-center gap-2.5">
            <Fingerprint className="h-4 w-4 text-copper-500" /> Checksum <span className="font-mono text-paper/50">9f3a…c21e</span> locked at approval
          </li>
          <li className="flex items-center gap-2.5">
            <MessageSquare className="h-4 w-4 text-copper-500" /> v1 change request: “bigger bib number” - resolved
          </li>
          <li className="flex items-center gap-2.5">
            <Lock className="h-4 w-4 text-copper-500" /> Production files unlock only after approval
          </li>
        </ul>
        <div className="flex gap-2 border-t border-paper/10 p-4">
          <span className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-forest px-3 py-2.5 text-sm font-semibold text-paper">
            <Check className="h-4 w-4" /> Approved by customer
          </span>
          <span className="flex items-center justify-center gap-1.5 rounded-lg border border-paper/20 px-3 py-2.5 text-sm text-paper/70">
            <FileCheck2 className="h-4 w-4" /> PDF
          </span>
        </div>
      </div>
    </div>
  );
}
