/**
 * Versioned REST API: every route lives under /api/v1.
 */
import { Router } from 'express';
import mongoose from 'mongoose';
import { storage } from '../services/storage.service';
import { env } from '../config/env';
import auth from './auth.routes';
import products from './products.routes';
import pricing from './pricing.routes';
import designs from './designs.routes';
import templates from './templates.routes';
import uploads from './uploads.routes';
import orders from './orders.routes';
import payments from './payments.routes';
import proofs from './proofs.routes';
import production from './production.routes';
import csv from './csv.routes';
import invoices from './invoices.routes';
import admin from './admin.routes';
import reports from './reports.routes';
import notifications from './notifications.routes';
import files from './files.routes';
import gallery from './gallery.routes';

const api = Router();

api.get('/health', (_req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      storage: storage().name,
      payments: env.STRIPE_SECRET_KEY ? (env.STRIPE_SECRET_KEY.startsWith('sk_test') ? 'stripe-test' : 'stripe-live') : 'not-configured',
      email: env.SMTP_HOST ? 'smtp' : 'log-only',
      time: new Date().toISOString(),
    },
  });
});

api.use('/auth', auth);
api.use('/products', products);
api.use('/pricing', pricing);
api.use('/designs', designs);
api.use('/templates', templates);
api.use('/uploads', uploads);
api.use('/orders', orders);
api.use('/payments', payments);
api.use('/proofs', proofs);
api.use('/production', production);
api.use('/csv', csv);
api.use('/invoices', invoices);
api.use('/admin', admin);
api.use('/reports', reports);
api.use('/notifications', notifications);
api.use('/files', files);
api.use('/gallery', gallery);

export default api;
