import { Router } from 'express';
import * as c from '../controllers/auth.controller';
import { validate } from '../middleware/validate';
import { authenticate } from '../middleware/auth';
import { authLimiter } from '../middleware/rateLimit';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updateProfileSchema,
} from '../validators/auth.validators';

const r = Router();

r.post('/register', authLimiter, validate({ body: registerSchema }), c.register);
r.post('/login', authLimiter, validate({ body: loginSchema }), c.login);
r.post('/refresh', c.refresh);
r.post('/logout', c.logout);
r.post('/forgot-password', authLimiter, validate({ body: forgotPasswordSchema }), c.forgotPassword);
r.post('/reset-password', authLimiter, validate({ body: resetPasswordSchema }), c.resetPassword);
r.get('/me', authenticate, c.me);
r.patch('/me', authenticate, validate({ body: updateProfileSchema }), c.updateProfile);
r.post('/change-password', authenticate, validate({ body: changePasswordSchema }), c.changePassword);

export default r;
