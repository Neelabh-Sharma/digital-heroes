import { Router } from 'express';
import * as c from '../controllers/orders.controller';
import { authenticate, authorize } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  approveSchema,
  idParams,
  issueVersionSchema,
  itemIdParams,
  listProofsQuery,
  messageSchema,
  versionIdParams,
} from '../validators/order.validators';

const r = Router();
r.use(authenticate);

r.get('/', validate({ query: listProofsQuery }), c.listProofs);
r.post('/items/:itemId/versions', authorize('admin'), validate({ params: itemIdParams, body: issueVersionSchema }), c.issueVersion);
r.post('/versions/:versionId/approve', validate({ params: versionIdParams, body: approveSchema }), c.approveVersion);
r.post('/versions/:versionId/request-changes', validate({ params: versionIdParams, body: messageSchema }), c.requestChanges);
r.post('/versions/:versionId/comments', validate({ params: versionIdParams, body: messageSchema }), c.addComment);
r.get('/:id', validate({ params: idParams }), c.getProof);

export default r;
