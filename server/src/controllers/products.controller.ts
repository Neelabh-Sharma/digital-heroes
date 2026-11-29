import type { Request, Response } from 'express';
import * as catalog from '../services/catalog.service';
import { audit } from '../services/audit.service';
import { created, ok, pageMeta, pageParams, paginated } from '../utils/response';

const isAdmin = (req: Request) => req.user?.role === 'admin';

/* ---------------------------------------------------------------- public */

export async function listCategories(req: Request, res: Response) {
  const all = !!req.valid.query?.all && isAdmin(req);
  return ok(res, await catalog.listCategories(all));
}

export async function listProducts(req: Request, res: Response) {
  const { page, limit } = pageParams(req.valid.query ?? {}, 24);
  const { category, q } = req.valid.query ?? {};
  const r = await catalog.listProducts({ category, q, page, limit });
  return paginated(res, r.items, pageMeta(page, limit, r.total));
}

export async function getProduct(req: Request, res: Response) {
  return ok(res, await catalog.getProductDetail(req.valid.params.slug, isAdmin(req)));
}

/* ---------------------------------------------------------------- admin: products */

export async function adminListProducts(req: Request, res: Response) {
  const { page, limit } = pageParams(req.valid.query ?? {}, 50);
  const { category, q, status } = req.valid.query ?? {};
  const r = await catalog.listProducts({ category, q, page, limit, admin: true, status: status ?? 'all' });
  return paginated(res, r.items, pageMeta(page, limit, r.total));
}

export async function createProduct(req: Request, res: Response) {
  const product = await catalog.createProduct(req.valid.body);
  await audit({ actor: req.user, action: 'product.create', entityType: 'Product', entityId: product?._id, summary: `Created product ${product?.name}`, req });
  return created(res, product);
}

export async function updateProduct(req: Request, res: Response) {
  const product = await catalog.updateProduct(req.valid.params.id, req.valid.body);
  await audit({
    actor: req.user,
    action: 'product.update',
    entityType: 'Product',
    entityId: req.valid.params.id,
    summary: `Updated product ${product?.name}`,
    meta: { fields: Object.keys(req.valid.body) },
    req,
  });
  return ok(res, product);
}

export async function deactivateProduct(req: Request, res: Response) {
  const product = await catalog.deactivateProduct(req.valid.params.id);
  await audit({ actor: req.user, action: 'product.deactivate', entityType: 'Product', entityId: product._id, summary: `Deactivated ${product.name}`, req });
  return ok(res, product);
}

/* ---------------------------------------------------------------- admin: categories */

export async function createCategory(req: Request, res: Response) {
  const cat = await catalog.createCategory(req.valid.body);
  await audit({ actor: req.user, action: 'category.create', entityType: 'ProductCategory', entityId: cat._id, summary: `Created division ${cat.name}`, req });
  return created(res, cat);
}

export async function updateCategory(req: Request, res: Response) {
  const cat = await catalog.updateCategory(req.valid.params.id, req.valid.body);
  await audit({ actor: req.user, action: 'category.update', entityType: 'ProductCategory', entityId: cat._id, summary: `Updated division ${cat.name}`, req });
  return ok(res, cat);
}

/* ---------------------------------------------------------------- admin: materials */

export async function listMaterials(req: Request, res: Response) {
  const { kind } = req.valid.query ?? {};
  return ok(res, await catalog.listMaterials(kind, true));
}

export async function createMaterial(req: Request, res: Response) {
  const m = await catalog.createMaterial(req.valid.body);
  await audit({ actor: req.user, action: 'material.create', entityType: 'Material', entityId: m._id, summary: `Created ${m.kind} ${m.name}`, req });
  return created(res, m);
}

export async function updateMaterial(req: Request, res: Response) {
  const m = await catalog.updateMaterial(req.valid.params.id, req.valid.body);
  await audit({
    actor: req.user,
    action: 'material.update',
    entityType: 'Material',
    entityId: m._id,
    summary: `Updated ${m.kind} ${m.name}`,
    meta: { fields: Object.keys(req.valid.body) },
    req,
  });
  return ok(res, m);
}

/* ---------------------------------------------------------------- admin: attributes */

export async function listAttributes(req: Request, res: Response) {
  return ok(res, await catalog.listAttributes(req.valid.params.id));
}

export async function createAttribute(req: Request, res: Response) {
  const a = await catalog.createAttribute(req.valid.params.id, req.valid.body);
  await audit({ actor: req.user, action: 'attribute.create', entityType: 'ProductAttribute', entityId: a._id, summary: `Added option ${a.label}`, req });
  return created(res, a);
}

export async function updateAttribute(req: Request, res: Response) {
  const a = await catalog.updateAttribute(req.valid.params.attrId, req.valid.body);
  await audit({ actor: req.user, action: 'attribute.update', entityType: 'ProductAttribute', entityId: a._id, summary: `Updated option ${a.label}`, req });
  return ok(res, a);
}

export async function deleteAttribute(req: Request, res: Response) {
  const a = await catalog.deleteAttribute(req.valid.params.attrId);
  await audit({ actor: req.user, action: 'attribute.delete', entityType: 'ProductAttribute', entityId: a._id, summary: `Removed option ${a.label}`, req });
  return ok(res, { deleted: true, id: String(a._id) });
}
