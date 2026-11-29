/**
 * Catalogue routes. Static paths (/categories, /materials, /admin/all, /attributes/...) are
 * registered BEFORE the /:slug catch-all so they are never captured as a product slug.
 */
import { Router } from 'express';
import * as c from '../controllers/products.controller';
import { optionalAuth, requireAdmin } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  adminProductListQuery,
  attrParams,
  categoryListQuery,
  createAttributeSchema,
  createCategorySchema,
  createMaterialSchema,
  createProductSchema,
  idParams,
  materialListQuery,
  productListQuery,
  slugParams,
  updateAttributeSchema,
  updateCategorySchema,
  updateMaterialSchema,
  updateProductSchema,
} from '../validators/catalog.validators';

const r = Router();

// Divisions
r.get('/categories', optionalAuth, validate({ query: categoryListQuery }), c.listCategories);
r.post('/categories', ...requireAdmin, validate({ body: createCategorySchema }), c.createCategory);
r.patch('/categories/:id', ...requireAdmin, validate({ params: idParams, body: updateCategorySchema }), c.updateCategory);

// Substrates & finishes
r.get('/materials', ...requireAdmin, validate({ query: materialListQuery }), c.listMaterials);
r.post('/materials', ...requireAdmin, validate({ body: createMaterialSchema }), c.createMaterial);
r.patch('/materials/:id', ...requireAdmin, validate({ params: idParams, body: updateMaterialSchema }), c.updateMaterial);

// Admin product list (includes inactive)
r.get('/admin/all', ...requireAdmin, validate({ query: adminProductListQuery }), c.adminListProducts);

// Product-specific options
r.patch('/attributes/:attrId', ...requireAdmin, validate({ params: attrParams, body: updateAttributeSchema }), c.updateAttribute);
r.delete('/attributes/:attrId', ...requireAdmin, validate({ params: attrParams }), c.deleteAttribute);
r.get('/:id/attributes', ...requireAdmin, validate({ params: idParams }), c.listAttributes);
r.post('/:id/attributes', ...requireAdmin, validate({ params: idParams, body: createAttributeSchema }), c.createAttribute);

// Products
r.get('/', validate({ query: productListQuery }), c.listProducts);
r.post('/', ...requireAdmin, validate({ body: createProductSchema }), c.createProduct);
r.patch('/:id', ...requireAdmin, validate({ params: idParams, body: updateProductSchema }), c.updateProduct);
r.delete('/:id', ...requireAdmin, validate({ params: idParams }), c.deactivateProduct);
r.get('/:slug', optionalAuth, validate({ params: slugParams }), c.getProduct);

export default r;
