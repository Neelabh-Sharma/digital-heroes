import { Router } from 'express';
import * as c from '../controllers/payments.controller';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { checkoutSchema, orderIdParams } from '../validators/order.validators';

/** The Stripe webhook (raw body) is mounted directly in app.ts before express.json(). */
const r = Router();

r.post('/checkout-session', authenticate, validate({ body: checkoutSchema }), c.createCheckoutSession);
r.get('/orders/:orderId/status', authenticate, validate({ params: orderIdParams }), c.paymentStatus);

export default r;
