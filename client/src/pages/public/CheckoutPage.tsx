import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { AxiosError } from 'axios';
import { AlertTriangle, ArrowLeft, CreditCard, Lock, ShieldCheck, ShoppingBag } from 'lucide-react';
import type { CheckoutSession, Order } from '@/types/api';
import { errorCode, errorMessage, post } from '@/services/api';
import { useAuth } from '@/store/auth';
import { useCart, type CartLine } from '@/store/cart';
import { LineSummary, taxRowLabel, useCartQuotes } from '@/components/product/cartLines';
import { SpecLabel } from '@/components/site/Decor';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';
import { EmptyState } from '@/components/common/PageHeader';
import { cn, formatMoney } from '@/lib/utils';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(120),
  email: z.string().trim().email('Enter a valid email'),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  company: z.string().trim().max(160).optional().or(z.literal('')),
  line1: z.string().trim().min(3, 'Enter the street address').max(200),
  line2: z.string().trim().max(200).optional().or(z.literal('')),
  city: z.string().trim().min(2, 'Enter the city').max(100),
  state: z.string().trim().max(100).optional().or(z.literal('')),
  postalCode: z.string().trim().min(3, 'Enter the postal code').max(20),
  country: z
    .string()
    .trim()
    .length(2, 'Use a 2-letter country code, e.g. IN')
    .transform((v) => v.toUpperCase()),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
});
type FormValues = z.input<typeof schema>;

/** Orders already created for this exact cart (so a retried payment never duplicates the order). */
const PENDING_KEY = 'dh-pending-order';
const cartSignature = (lines: CartLine[]) => lines.map((l) => l.key).join('|');
function readPending(sig: string): { id: string; orderNumber: string } | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    const p = raw ? (JSON.parse(raw) as { id: string; orderNumber: string; sig: string }) : null;
    return p && p.sig === sig ? p : null;
  } catch {
    return null;
  }
}
const writePending = (v: { id: string; orderNumber: string; sig: string } | null) => {
  try {
    if (v) sessionStorage.setItem(PENDING_KEY, JSON.stringify(v));
    else sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* storage unavailable - worst case a retry creates a second QUOTE order */
  }
};

const opt = (v?: string) => (v && v.trim() ? v.trim() : undefined);

export default function CheckoutPage() {
  useDocumentTitle('Checkout');
  const user = useAuth((s) => s.user);
  const lines = useCart((s) => s.lines);
  const clearCart = useCart((s) => s.clear);
  const { lineState, totals, taxLabel, taxRate, anyError, anyLoading } = useCartQuotes(lines);
  const [serverError, setServerError] = useState<{ message: string; order?: { id: string; orderNumber: string } } | null>(null);
  const [unconfigured, setUnconfigured] = useState<{ id: string; orderNumber: string } | null>(null);
  const [stage, setStage] = useState<'idle' | 'order' | 'payment' | 'redirect'>('idle');
  const sig = useMemo(() => cartSignature(lines), [lines]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: user?.name ?? '',
      email: user?.email ?? '',
      phone: user?.phone ?? '',
      company: user?.company ?? '',
      line1: user?.address?.line1 ?? '',
      line2: user?.address?.line2 ?? '',
      city: user?.address?.city ?? '',
      state: user?.address?.state ?? '',
      postalCode: user?.address?.postalCode ?? '',
      country: user?.address?.country ?? 'IN',
      notes: '',
    },
  });

  const onSubmit = handleSubmit(async (raw) => {
    const v = schema.parse(raw);
    setServerError(null);
    let order = readPending(sig);
    try {
      if (!order) {
        setStage('order');
        const created = await post<Order>('/orders', {
          items: lines.map((l) => l.item),
          customerDetails: {
            name: v.name,
            email: v.email,
            phone: opt(v.phone),
            company: opt(v.company),
            address: { line1: v.line1, line2: opt(v.line2), city: v.city, state: opt(v.state), postalCode: v.postalCode, country: v.country },
          },
          notes: opt(v.notes),
        });
        order = { id: created._id, orderNumber: created.orderNumber };
        writePending({ ...order, sig });
      }
    } catch (err) {
      setStage('idle');
      setServerError({ message: errorMessage(err, 'Could not create your order') });
      return;
    }

    try {
      setStage('payment');
      const session = await post<CheckoutSession>('/payments/checkout-session', { orderId: order.id });
      setStage('redirect');
      // Stripe-hosted checkout; the result page confirms payment via the webhook-backed status endpoint.
      window.location.href = session.url;
    } catch (err) {
      setStage('idle');
      const status = (err as AxiosError).response?.status;
      if (errorCode(err) === 'PAYMENTS_NOT_CONFIGURED' || status === 503) {
        // The order exists (status QUOTE) and holds the cart items, so the local cart can be emptied.
        writePending(null);
        clearCart();
        setUnconfigured(order);
        return;
      }
      setServerError({ message: errorMessage(err, 'Could not start payment'), order });
    }
  });

  if (unconfigured) {
    return (
      <div className="container max-w-2xl py-16">
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 sm:p-8">
          <AlertTriangle className="h-6 w-6 text-amber-700" />
          <h1 className="mt-3 font-display text-2xl font-bold text-ink">Order saved - online payment isn’t available</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-700">
            Your order <strong className="font-mono">{unconfigured.orderNumber}</strong> was created and is held as a <strong>quote</strong>. Card payments are not configured on this
            server yet, so nothing was charged and production has not started. You can pay from the order page once payments are enabled, or contact the studio.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild>
              <Link to={`/dashboard/orders/${unconfigured.id}`}>View order {unconfigured.orderNumber}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/products">Back to products</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!lines.length) {
    return (
      <div className="container max-w-3xl py-16">
        <EmptyState
          icon={<ShoppingBag className="h-5 w-5" />}
          title="Nothing to check out"
          description="Your cart is empty."
          action={
            <Button asChild>
              <Link to="/products">Browse products</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const busy = stage !== 'idle';
  const payLabel = stage === 'order' ? 'Creating order…' : stage === 'payment' ? 'Opening secure payment…' : stage === 'redirect' ? 'Redirecting to Stripe…' : anyLoading ? 'Re-checking prices…' : `Pay ${formatMoney(totals.total, totals.currency)}`;
  const fieldProps = (name: keyof FormValues) => ({ id: name, 'aria-invalid': !!errors[name], ...register(name) });

  return (
    <div className="container pb-28 pt-10 sm:py-14">
      <Link to="/cart" className="inline-flex items-center gap-1 text-sm font-medium text-ink-600 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Back to cart
      </Link>
      <div className="mt-4">
        <SpecLabel k="Checkout" v="Step 1 of 2 · details" />
        <h1 className="mt-3 font-display text-3xl font-bold text-ink sm:text-4xl">Delivery & contact</h1>
      </div>

      <form onSubmit={onSubmit} noValidate className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-6">
          {serverError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <p className="font-semibold">{serverError.message}</p>
              {serverError.order && (
                <p className="mt-1">
                  Your order <span className="font-mono">{serverError.order.orderNumber}</span> is saved as a quote - try again, or{' '}
                  <Link className="font-semibold underline" to={`/dashboard/orders/${serverError.order.id}`}>
                    open it in your dashboard
                  </Link>
                  .
                </p>
              )}
            </div>
          )}

          <fieldset className="rounded-xl border border-ink/10 bg-card p-5 shadow-card sm:p-6" disabled={busy}>
            <legend className="sr-only">Contact</legend>
            <h2 className="mb-4 font-display text-lg font-semibold">Contact</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="name" error={errors.name?.message}>
                <Input autoComplete="name" {...fieldProps('name')} />
              </Field>
              <Field label="Email" htmlFor="email" error={errors.email?.message}>
                <Input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} {...fieldProps('email')} />
              </Field>
              <Field label="Phone (optional)" htmlFor="phone" error={errors.phone?.message}>
                <Input type="tel" inputMode="tel" autoComplete="tel" {...fieldProps('phone')} />
              </Field>
              <Field label="Company / club (optional)" htmlFor="company" error={errors.company?.message}>
                <Input autoComplete="organization" {...fieldProps('company')} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-ink/10 bg-card p-5 shadow-card sm:p-6" disabled={busy}>
            <legend className="sr-only">Delivery address</legend>
            <h2 className="mb-4 font-display text-lg font-semibold">Delivery address</h2>
            <div className="grid gap-4 sm:grid-cols-6">
              <Field className="sm:col-span-6" label="Address line 1" htmlFor="line1" error={errors.line1?.message}>
                <Input autoComplete="address-line1" {...fieldProps('line1')} />
              </Field>
              <Field className="sm:col-span-6" label="Address line 2 (optional)" htmlFor="line2" error={errors.line2?.message}>
                <Input autoComplete="address-line2" {...fieldProps('line2')} />
              </Field>
              <Field className="sm:col-span-3" label="City" htmlFor="city" error={errors.city?.message}>
                <Input autoComplete="address-level2" {...fieldProps('city')} />
              </Field>
              <Field className="sm:col-span-3" label="State (optional)" htmlFor="state" error={errors.state?.message}>
                <Input autoComplete="address-level1" {...fieldProps('state')} />
              </Field>
              <Field className="sm:col-span-3" label="Postal code" htmlFor="postalCode" error={errors.postalCode?.message}>
                <Input autoComplete="postal-code" {...fieldProps('postalCode')} />
              </Field>
              <Field className="sm:col-span-3" label="Country code" htmlFor="country" error={errors.country?.message} hint="2 letters, e.g. IN">
                <Input autoComplete="country" autoCapitalize="characters" maxLength={2} className="uppercase" {...fieldProps('country')} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-ink/10 bg-card p-5 shadow-card sm:p-6" disabled={busy}>
            <legend className="sr-only">Notes</legend>
            <Field label="Notes for the studio (optional)" htmlFor="notes" error={errors.notes?.message} hint="Delivery instructions, event date, anything we should know.">
              <Textarea rows={3} {...fieldProps('notes')} />
            </Field>
          </fieldset>
        </div>

        <aside aria-label="Order summary">
          <div className="sticky top-20 overflow-hidden rounded-xl border border-ink/10 bg-card shadow-card">
            <div className="grid-paper-dark flex items-center justify-between bg-ink px-5 py-3 text-paper">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-paper/70">Order summary</span>
              <span className="font-mono text-[10.5px] uppercase text-paper/50">{lines.length} lines</span>
            </div>
            <ul className="max-h-[340px] divide-y divide-ink/10 overflow-y-auto">
              {lineState.map(({ line, quote, error }) => (
                <li key={line.key} className="flex items-start justify-between gap-3 px-5 py-3.5">
                  <LineSummary line={line} compact />
                  <span className={cn('shrink-0 text-sm font-semibold tabular-nums', error ? 'text-amber-700' : 'text-ink')}>{error ? 'Invalid' : quote ? formatMoney(quote.total, quote.currency) : '—'}</span>
                </li>
              ))}
            </ul>
            <dl className="space-y-1.5 border-t border-ink/10 p-5 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-600">Subtotal</dt>
                <dd className="tabular-nums">{formatMoney(totals.subtotal, totals.currency)}</dd>
              </div>
              {totals.discount > 0 && (
                <div className="flex justify-between text-forest">
                  <dt>Volume discounts</dt>
                  <dd className="tabular-nums">− {formatMoney(totals.discount, totals.currency)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ink-600">Net (ex. tax)</dt>
                <dd className="tabular-nums">{formatMoney(totals.total - totals.tax, totals.currency)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-600">{taxRowLabel(taxLabel, taxRate)}</dt>
                <dd className="tabular-nums">{formatMoney(totals.tax, totals.currency)}</dd>
              </div>
              <div className="flex items-baseline justify-between border-t border-dashed border-ink/15 pt-3">
                <dt className="font-semibold">Total</dt>
                <dd className="font-display text-2xl font-bold tabular-nums">{formatMoney(totals.total, totals.currency)}</dd>
              </div>
            </dl>
            <div className="space-y-3 px-5 pb-5">
              <Button type="submit" size="lg" className="w-full" loading={busy} disabled={anyError || anyLoading}>
                {!busy && <CreditCard />}
                {payLabel}
              </Button>
              {anyError && (
                <p className="text-center text-xs text-amber-800">
                  A line can’t be priced - <Link to="/cart" className="underline">fix it in the cart</Link>.
                </p>
              )}
              <ul className="space-y-1.5 text-xs text-ink-600">
                <li className="flex gap-2">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest" /> Card details are entered on Stripe’s hosted page - never on this site.
                </li>
                <li className="flex gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest" /> Final amounts are calculated by our server; proofs follow payment.
                </li>
              </ul>
            </div>
          </div>
        </aside>

        {/* Mobile: the pay action stays in reach while filling the form */}
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/10 bg-paper/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 shadow-[0_-8px_24px_-16px_rgba(20,26,38,.35)] backdrop-blur-md lg:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">
                <Lock className="h-3 w-3" aria-hidden /> Total incl. {taxLabel}
              </div>
              <div className="font-display text-xl font-bold tabular-nums text-ink">{formatMoney(totals.total, totals.currency)}</div>
            </div>
            <Button type="submit" className="h-11 shrink-0 px-5" loading={busy} disabled={anyError || anyLoading}>
              {busy ? 'Processing…' : 'Pay securely'}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
