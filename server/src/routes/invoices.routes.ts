import { Router } from 'express';
import * as c from '../controllers/orders.controller';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { idParams, pageQuery } from '../validators/order.validators';

const r = Router();
r.use(authenticate);

r.get('/', validate({ query: pageQuery }), c.listInvoices);
r.get('/:id', validate({ params: idParams }), c.getInvoice);
r.get('/:id/download', validate({ params: idParams }), c.downloadInvoice);

export default r;
