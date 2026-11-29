import { Router } from 'express';
import * as c from '../controllers/designs.controller';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  createDesignSchema,
  designIdParams,
  exportDesignQuery,
  listDesignsQuery,
  previewDesignSchema,
  updateDesignSchema,
} from '../validators/design.validators';

const r = Router();
r.use(authenticate);

r.get('/', validate({ query: listDesignsQuery }), c.list);
r.post('/', validate({ body: createDesignSchema }), c.create);
r.get('/:id', validate({ params: designIdParams }), c.get);
r.patch('/:id', validate({ params: designIdParams, body: updateDesignSchema }), c.update);
r.delete('/:id', validate({ params: designIdParams }), c.remove);
r.post('/:id/duplicate', validate({ params: designIdParams }), c.duplicate);
r.post('/:id/preview', validate({ params: designIdParams, body: previewDesignSchema }), c.preview);
r.get('/:id/export', validate({ params: designIdParams, query: exportDesignQuery }), c.exportDesign);

export default r;
