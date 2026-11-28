import type { Request, Response } from 'express';

/** Stripe webhook (raw body). Implemented by the payments module. */
export async function stripeWebhook(_req: Request, res: Response) {
  res.status(503).json({ success: false, error: { code: 'NOT_IMPLEMENTED', message: 'Payments not implemented yet' } });
}
