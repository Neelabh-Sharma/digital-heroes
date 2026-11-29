import { Router } from 'express';
import * as c from '../controllers/orders.controller';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  artworkRevisionSchema,
  cancelOrderSchema,
  createOrderSchema,
  idParams,
  itemParams,
  listOrdersQuery,
} from '../validators/order.validators';

/** Orders (C own data / A all). Ownership is enforced in order.service (404 for foreign orders). */
const r = Router();
r.use(authenticate);

r.post('/', validate({ body: createOrderSchema }), c.createOrder);
r.get('/', validate({ query: listOrdersQuery }), c.listOrders);
r.get('/:id', validate({ params: idParams }), c.getOrder);
r.post('/:id/cancel', validate({ params: idParams, body: cancelOrderSchema }), c.cancelOrder);
r.post('/:id/reorder', validate({ params: idParams }), c.reorder);
r.patch('/:orderId/items/:itemId/artwork', validate({ params: itemParams, body: artworkRevisionSchema }), c.reviseArtwork);

export default r;
