import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { Bell, CheckCircle2, Clock, CreditCard, Factory, FileCheck2, Loader2, XCircle } from 'lucide-react';
import type { CheckoutSession, OrderStatus, PaymentStatus } from '@/types/api';
import { errorMessage, get, post } from '@/services/api';
import { useCart } from '@/store/cart';
import { CropFrame, SpecLabel } from '@/components/site/Decor';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { Button } from '@/components/ui/button';
import { PipelineTracker } from '@/components/common/StatusBadge';

const POLL_MS = 2000;
const TIMEOUT_MS = 90_000;

/**
 * Stripe redirects here after checkout. The redirect itself proves nothing: we poll the
 * webhook-backed status endpoint and only show success once the server marks the order paid.
 */
export default function CheckoutResultPage() {
  useDocumentTitle('Payment status');
  const [params] = useSearchParams();
  const orderId = params.get('order') ?? '';
  const sessionId = params.get('session_id');
  const cancelled = params.get('cancelled') === '1' || params.get('cancelled') === 'true';
  const clearCart = useCart((s) => s.clear);
  const started = useRef(Date.now());
  const [timedOut, setTimedOut] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const status = useQuery({
    queryKey: ['payment-status', orderId],
    queryFn: () => get<{ paymentStatus: PaymentStatus; status: OrderStatus }>(`/payments/orders/${orderId}/status`),
    enabled: !!orderId,
    refetchInterval: (q) => {
      const s = q.state.data?.paymentStatus;
      if (s === 'paid' || s === 'failed' || s === 'refunded' || cancelled || timedOut) return false;
      return POLL_MS;
    },
    retry: 2,
  });

  const paid = status.data?.paymentStatus === 'paid';
  const failed = status.data?.paymentStatus === 'failed';

  useEffect(() => {
    if (paid) {
      clearCart();
      try {
        sessionStorage.removeItem('dh-pending-order');
      } catch {
        /* ignore */
      }
    }
  }, [paid, clearCart]);

  useEffect(() => {
    if (paid || cancelled) return;
    const t = setTimeout(() => setTimedOut(true), Math.max(0, TIMEOUT_MS - (Date.now() - started.current)));
    return () => clearTimeout(t);
  }, [paid, cancelled]);

  const retryPayment = async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      const s = await post<CheckoutSession>('/payments/checkout-session', { orderId });
      window.location.href = s.url;
    } catch (err) {
      setRetryError(errorMessage(err, 'Could not start payment'));
      setRetrying(false);
    }
  };

  const orderLink = `/dashboard/orders/${orderId}`;
  const reduce = useReducedMotion();

  let view: { icon: ReactNode; tone: string; title: string; body: string };
  if (!orderId) view = { icon: <XCircle className="h-7 w-7" />, tone: 'text-destructive', title: 'Missing order reference', body: 'This page needs an order reference from the payment provider. Check your orders in the dashboard.' };
  else if (paid) view = { icon: <CheckCircle2 className="h-7 w-7" />, tone: 'text-forest', title: 'Payment received - you’re on the press schedule', body: 'Thank you! Your order is confirmed and nothing more is needed right now. Here’s what happens next.' };
  else if (failed) view = { icon: <XCircle className="h-7 w-7" />, tone: 'text-destructive', title: 'Payment failed', body: 'Your card was not charged successfully. You can try again - the order is kept as a quote.' };
  else if (cancelled) view = { icon: <XCircle className="h-7 w-7" />, tone: 'text-amber-700', title: 'Payment cancelled', body: 'No payment was taken. Your order is saved as a quote, so you can pay whenever you’re ready.' };
  else if (status.isError) view = { icon: <XCircle className="h-7 w-7" />, tone: 'text-destructive', title: 'Couldn’t check payment status', body: errorMessage(status.error) };
  else if (timedOut) view = { icon: <Clock className="h-7 w-7" />, tone: 'text-amber-700', title: 'Still confirming your payment', body: 'Stripe hasn’t confirmed the payment with us yet. This can take a minute - we’ll notify you as soon as it lands. You don’t need to pay again.' };
  else view = { icon: <Loader2 className="h-7 w-7 animate-spin" />, tone: 'text-copper', title: 'Confirming payment…', body: 'Waiting for confirmation from Stripe. Please keep this page open for a moment.' };

  return (
    <section className="grid-paper">
      <div className="container flex min-h-[64vh] max-w-2xl flex-col items-center justify-center py-16 text-center">
        <CropFrame className="w-full">
          <div className="rounded-2xl border border-ink/10 bg-card p-6 shadow-lift sm:p-10" aria-live="polite">
            {paid ? (
              <div className="relative mx-auto h-16 w-16">
                {!reduce && (
                  <motion.span
                    aria-hidden
                    className="absolute inset-0 rounded-full bg-forest/25"
                    initial={{ scale: 0.6, opacity: 0.9 }}
                    animate={{ scale: 1.9, opacity: 0 }}
                    transition={{ duration: 0.9, ease: 'easeOut', repeat: 1, repeatDelay: 0.25 }}
                  />
                )}
                <motion.div
                  className="relative flex h-16 w-16 items-center justify-center rounded-full bg-forest text-paper shadow-lift"
                  initial={reduce ? false : { scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 18 }}
                >
                  <CheckCircle2 className="h-8 w-8" />
                </motion.div>
              </div>
            ) : (
              <div className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-paper-200 ${view.tone}`}>{view.icon}</div>
            )}
            <div className="mt-5">
              <SpecLabel k="Order" v={orderId ? `…${orderId.slice(-8)}` : '—'} />
            </div>
            <h1 className="mt-2 font-display text-3xl font-bold text-ink">{view.title}</h1>
            <p className="mx-auto mt-3 max-w-md text-ink-600">{view.body}</p>
            {status.data && status.data.status !== 'CANCELLED' && (
              <div className="mx-auto mt-8 max-w-md text-left">
                <PipelineTracker status={status.data.status} />
              </div>
            )}
            {paid && <NextSteps />}
            {sessionId && <p className="mt-6 font-mono text-[10px] uppercase tracking-wider text-ink-300">Session {sessionId.slice(0, 14)}…</p>}
            {retryError && <p className="mt-4 text-sm text-destructive">{retryError}</p>}
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              {orderId && (
                <Button asChild variant={paid ? 'default' : 'outline'} size={paid ? 'lg' : 'default'}>
                  <Link to={orderLink}>{paid ? 'Track your order' : 'View order'}</Link>
                </Button>
              )}
              {orderId && (cancelled || failed) && (
                <Button onClick={retryPayment} loading={retrying}>
                  <CreditCard /> Try payment again
                </Button>
              )}
              {timedOut && !paid && (
                <Button
                  variant="outline"
                  onClick={() => {
                    started.current = Date.now();
                    setTimedOut(false);
                    void status.refetch();
                  }}
                >
                  Check again
                </Button>
              )}
              {paid && (
                <Button asChild variant="outline" size="lg">
                  <Link to="/products">Keep browsing</Link>
                </Button>
              )}
            </div>
          </div>
        </CropFrame>
      </div>
    </section>
  );
}

/** What happens after payment - sets expectations for the proof-approval gate. */
function NextSteps() {
  const steps = [
    { icon: FileCheck2, title: 'We prepare your proof', body: 'Usually within 1 working day, for every line in the order.' },
    { icon: Bell, title: 'You review and approve it', body: 'We notify you when it’s ready - approve or request changes from Proofs in your dashboard.', link: { to: '/dashboard/proofs', label: 'Open proofs' } },
    { icon: Factory, title: 'Production starts', body: 'Only approved artwork goes to press. Track each stage from your order page.' },
  ];
  return (
    <ol className="mx-auto mt-8 max-w-md space-y-3 border-t border-dashed border-ink/15 pt-6 text-left" aria-label="What happens next">
      {steps.map((s, i) => (
        <li key={s.title} className="flex gap-3">
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink text-paper">
            <s.icon className="h-4 w-4" aria-hidden />
            <span className="absolute -right-1.5 -top-1.5 rounded bg-copper px-1 font-mono text-[9px] font-semibold text-paper">{`0${i + 1}`}</span>
          </span>
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold text-ink">{s.title}</p>
            <p className="text-sm text-ink-600">
              {s.body}{' '}
              {s.link && (
                <Link to={s.link.to} className="font-semibold text-copper-700 hover:underline">
                  {s.link.label}
                </Link>
              )}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
