import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { RegistrationMark, SpecLabel } from './Decor';

/** Split layout for auth pages: brand panel (lg+) + form card. */
export function AuthShell({ eyebrow, title, description, children, aside }: { eyebrow: string; title: string; description?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="container grid gap-10 py-10 sm:py-14 lg:grid-cols-[1fr_minmax(0,460px)] lg:items-start lg:gap-16">
      <div className="grid-paper-dark relative hidden overflow-hidden rounded-2xl bg-ink p-10 text-paper lg:block">
        <RegistrationMark className="absolute right-6 top-6 text-paper/25" size={22} />
        <SpecLabel dark k="Digital Heroes" v="Customer studio" />
        <h2 className="mt-6 max-w-sm font-display text-4xl font-bold leading-[1.05]">Your jobs, proofs and invoices in one place.</h2>
        <ul className="mt-8 space-y-3 text-sm text-paper/75">
          {['Save designs and reorder approved artwork', 'Approve or comment on every proof version', 'Track each order from quote to dispatch', 'Download invoices for your accounts'].map((t) => (
            <li key={t} className="flex gap-3">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-copper">
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
              {t}
            </li>
          ))}
        </ul>
        {aside && <div className="mt-10">{aside}</div>}
      </div>
      <div className="w-full">
        <div className="eyebrow mb-2">{eyebrow}</div>
        <h1 className="font-display text-3xl font-bold text-ink">{title}</h1>
        {description && <p className="mt-2 text-sm text-ink-600">{description}</p>}
        <div className="mt-6 rounded-xl border border-ink/10 bg-card p-5 shadow-card sm:p-6">{children}</div>
      </div>
    </div>
  );
}

/** Only allow same-origin relative redirects (prevents open-redirects via ?next=). */
export function safeNext(next: string | null): string | null {
  if (!next) return null;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  return next;
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
      {message}
    </div>
  );
}
