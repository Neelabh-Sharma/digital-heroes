# UX polish brief (shared by all UI work)

Goal: a calm, premium, *fast-feeling* web-to-print studio. Every screen should answer "where am I, what can I do next, did it work?" without the user thinking.

## Visual language (keep - do not rebrand)
- Tokens in `client/src/index.css` + `tailwind.config.js`: paper background, ink text, **copper = the one primary action per view**, forest = success / approved, destructive = red.
- Type: Space Grotesk (display/headings), Inter (body), JetBrains Mono (`.eyebrow`, numbers, order numbers, dimensions).
- Radius `--radius` 0.75rem, shadows `shadow-card` / `shadow-lift`. Motif: `.grid-paper`, `.crop-corners` (print-shop feel) - use sparingly.
- Spacing rhythm: 4/8px grid; section padding `py-16 md:py-24` on marketing pages, `space-y-6` in app pages.

## Smoothness rules
1. **No layout jumps.** Every async region has a skeleton the same size as the loaded content (`Skeleton` from `@/components/ui/card`). Images get fixed aspect ratios.
2. **Never a blank screen.** Empty states explain + offer the next action (button). Errors use `ErrorState` with retry.
3. **Feedback within 100 ms.** Buttons show `loading` while mutating, optimistic updates where safe, `sonner` toasts for results (short, human copy).
4. **Motion** (framer-motion): 150-250 ms, ease-out, subtle (opacity + 4-8px translate). Respect `prefers-reduced-motion` (`useReducedMotion`). No motion on large lists beyond a light stagger of the first ~8 items. Never animate in a way that hides content until scroll if JS is slow - content must be readable without animation.
5. **Clear hierarchy:** one H1 per page, eyebrow above it, one copper CTA, secondary actions `outline`/`ghost`.
6. **Forms:** labels always visible, inline Zod errors under fields, disabled submit only while submitting (not to hide validation), Enter submits, autofocus first field on auth pages, correct `autocomplete` / `inputMode`.
7. **Mobile first:** works at 360px wide, tap targets >= 40px, no horizontal page scroll, sticky primary action on long mobile flows (product configurator, checkout, proof approval).
8. **Accessibility:** visible `focus-visible` rings, `aria-label` on icon-only buttons, color is never the only signal (icon + text on status badges), contrast AA.
9. **Copy:** plain, confident, specific ("Proof v2 approved - production unlocked" not "Success"). Money via `formatMoney`, dates via `formatDate`.
10. **Performance:** don't add new dependencies unless essential; prefer existing Radix/shadcn primitives in `components/ui`.

## Hard constraints
- Do not change the API contract (`client/src/types/api.ts`, `services/api.ts`) or server code.
- Do not change behaviour that tests or the proof/approval/production gates depend on - polish, don't re-architect.
- Stay inside your owned files; if you need a shared primitive changed, add a new component in your own area instead.
- `npm run typecheck -w client` and `npm run build -w client` must pass for your files. Do not commit.
