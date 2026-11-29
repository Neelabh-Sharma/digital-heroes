import { Router } from 'express';
import * as c from '../controllers/admin.controller';
import { requireAdmin } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { rangeQuery } from '../validators/order.validators';

const r = Router();
r.use(...requireAdmin);

r.get('/summary', validate({ query: rangeQuery }), c.reportSummary);
r.get('/xero-export.csv', validate({ query: rangeQuery }), c.xeroExport);

export default r;
