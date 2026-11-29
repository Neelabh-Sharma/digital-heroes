import type { Request, Response } from 'express';
import * as payments from '../services/payment.service';
import { ok } from '../utils/response';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';

/**
 * Stripe webhook. Mounted in app.ts with express.raw() BEFORE express.json(), so req.body is the
 * raw Buffer required for signature verification. Errors are answered here (not via next())
 * because this route sits outside the API router.
 */
export async function stripeWebhook(req: Request, res: Response) {
  try {
    const event = payments.constructWebhookEvent(req.body, req.headers['stripe-signature']);
    const result = await payments.handleStripeEvent(event);
    res.status(200).json({ success: true, data: { received: true, ...result } });
  } catch (err) {
    const e = err instanceof ApiError ? err : new ApiError(500, 'WEBHOOK_PROCESSING_FAILED', 'Webhook processing failed');
    if (e.statusCode >= 500) logger.error({ err }, 'Stripe webhook failed');
    res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
  }
}

export async function createCheckoutSession(req: Request, res: Response) {
  return ok(res, await payments.createCheckoutSession(req.user!, req.valid.body.orderId));
}

export async function paymentStatus(req: Request, res: Response) {
  return ok(res, await payments.paymentStatus(req.user!, req.valid.params.orderId));
}
