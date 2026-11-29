import { z } from 'zod';
import { Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Mirrors the server password policy: >= 8 chars with at least one letter and one number. */
export const passwordSchema = z
  .string()
  .min(8, 'At least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Include a letter')
  .regex(/[0-9]/, 'Include a number');

export const PASSWORD_RULES = [
  { label: '8+ characters', test: (p: string) => p.length >= 8 },
  { label: 'a letter', test: (p: string) => /[A-Za-z]/.test(p) },
  { label: 'a number', test: (p: string) => /[0-9]/.test(p) },
];

export function PasswordRules({ value }: { value: string }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1" aria-label="Password requirements">
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(value);
        return (
          <li key={r.label} className={cn('flex items-center gap-1 text-xs', ok ? 'text-forest' : 'text-ink-400')}>
            {ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />} {r.label}
          </li>
        );
      })}
    </ul>
  );
}
