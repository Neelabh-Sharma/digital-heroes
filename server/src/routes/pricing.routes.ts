import { Router } from 'express';
import * as c from '../controllers/pricing.controller';
import { optionalAuth, requireAdmin } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { idParams } from '../validators/catalog.validators';
import { createRuleSchema, quoteSchema, rulesQuery, updateRuleSchema } from '../validators/pricing.validators';

const r = Router();

r.post('/quote', validate({ body: quoteSchema }), c.createQuote);
r.get('/rules', optionalAuth, validate({ query: rulesQuery }), c.listRules);
r.post('/rules', ...requireAdmin, validate({ body: createRuleSchema }), c.createRule);
r.patch('/rules/:id', ...requireAdmin, validate({ params: idParams, body: updateRuleSchema }), c.updateRule);
r.delete('/rules/:id', ...requireAdmin, validate({ params: idParams }), c.deleteRule);

export default r;
