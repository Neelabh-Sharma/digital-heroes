import { Router } from 'express';
import * as c from '../controllers/admin.controller';
import { requireAdmin } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { auditQuery, customersQuery, idParams, statusChangeSchema, userPatchSchema } from '../validators/order.validators';

const r = Router();
r.use(...requireAdmin);

r.get('/overview', c.overview);
r.patch('/orders/:id/status', validate({ params: idParams, body: statusChangeSchema }), c.changeStatus);
r.post('/orders/:id/archive', validate({ params: idParams }), c.archive);
r.post('/orders/:id/unarchive', validate({ params: idParams }), c.unarchive);
r.get('/customers', validate({ query: customersQuery }), c.listCustomers);
r.get('/customers/:id', validate({ params: idParams }), c.getCustomer);
r.patch('/users/:id', validate({ params: idParams, body: userPatchSchema }), c.updateUser);
r.get('/settings', c.getSettings);
r.patch('/settings', c.patchSettings);
r.get('/audit-logs', validate({ query: auditQuery }), c.auditLogs);

export default r;
