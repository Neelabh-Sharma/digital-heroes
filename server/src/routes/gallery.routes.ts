import { Router } from 'express';
import { getGallery } from '../controllers/gallery.controller';
import { validate } from '../middleware/validate';
import { galleryQuery } from '../validators/catalog.validators';

const r = Router();

r.get('/', validate({ query: galleryQuery }), getGallery);

export default r;
