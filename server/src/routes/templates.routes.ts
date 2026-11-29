import { Router } from 'express';
import * as c from '../controllers/templates.controller';
import { optionalAuth, requireAdmin } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createTemplateSchema, idParams, templateListQuery, updateTemplateSchema } from '../validators/catalog.validators';

const r = Router();

r.get('/', optionalAuth, validate({ query: templateListQuery }), c.listTemplates);
r.get('/:id', optionalAuth, validate({ params: idParams }), c.getTemplate);
r.post('/', ...requireAdmin, validate({ body: createTemplateSchema }), c.createTemplate);
r.patch('/:id', ...requireAdmin, validate({ params: idParams, body: updateTemplateSchema }), c.updateTemplate);
r.delete('/:id', ...requireAdmin, validate({ params: idParams }), c.deleteTemplate);

export default r;
