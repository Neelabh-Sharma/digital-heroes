/**
 * Transactional email (order updates, proof status, completion alerts, password reset).
 * Uses SMTP via nodemailer when SMTP_HOST is configured; otherwise the message is logged
 * (status "logged") so development never silently drops mail and production status is honest.
 */
import nodemailer, { type Transporter } from 'nodemailer';
import { env, isTest } from '../config/env';
import { logger } from '../utils/logger';

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!env.SMTP_HOST) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

export interface MailResult {
  status: 'sent' | 'logged' | 'failed';
  error?: string;
}

/** Outbox kept in memory for tests (inspect via `sentMail`). */
export const sentMail: { to: string; subject: string; text: string }[] = [];

export async function sendMail(to: string, subject: string, text: string, html?: string): Promise<MailResult> {
  if (isTest) {
    sentMail.push({ to, subject, text });
    return { status: 'logged' };
  }
  const t = getTransporter();
  if (!t) {
    logger.info({ to, subject, text }, 'Email (SMTP not configured - logged only)');
    return { status: 'logged' };
  }
  try {
    await t.sendMail({ from: env.MAIL_FROM, to, subject, text, html: html ?? wrapHtml(subject, text) });
    return { status: 'sent' };
  } catch (err) {
    logger.error({ err, to, subject }, 'Email send failed');
    return { status: 'failed', error: (err as Error).message };
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function wrapHtml(title: string, text: string) {
  const body = escapeHtml(text).replace(/\n/g, '<br/>');
  return `<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;background:#f6f3ee;padding:24px;color:#1c2230">
<div style="max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:28px;border:1px solid #e6e0d6">
<div style="font-weight:700;letter-spacing:.08em;color:#c8642d;font-size:12px">DIGITAL HEROES</div>
<h2 style="margin:8px 0 16px">${escapeHtml(title)}</h2><p style="line-height:1.6">${body}</p></div></body></html>`;
}
