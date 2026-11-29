import { Router } from 'express';
import * as c from '../controllers/orders.controller';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { idParams, notificationsQuery } from '../validators/order.validators';

/** The caller's own notifications only. */
const r = Router();
r.use(authenticate);

r.get('/', validate({ query: notificationsQuery }), c.listNotifications);
r.get('/unread-count', c.unreadCount);
r.post('/read-all', c.markAllRead);
r.patch('/:id/read', validate({ params: idParams }), c.markRead);

export default r;
