/**
 * Notifications: always stored in-app; additionally emailed when the user opted in.
 * Call `notify(...)` from any service after a business event. Never throws.
 */
import { Notification, User, NOTIFICATION_TYPES } from '../models';
import { env } from '../config/env';
import { sendMail } from './email.service';
import { logger } from '../utils/logger';

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotifyInput {
  userId: unknown;
  type: NotificationType;
  title: string;
  message: string;
  /** client-relative link, e.g. /dashboard/orders/<id> */
  link?: string;
  meta?: Record<string, unknown>;
  email?: boolean;
}

export async function notify(input: NotifyInput) {
  try {
    const user = await User.findById(input.userId).select('email name notificationPrefs').lean();
    if (!user) return null;
    const n = await Notification.create({
      user: user._id,
      type: input.type,
      title: input.title,
      message: input.message,
      link: input.link,
      meta: input.meta,
    });
    const wantsEmail = input.email !== false && user.notificationPrefs?.email !== false;
    if (wantsEmail) {
      const url = input.link ? `${env.CLIENT_URL.replace(/\/$/, '')}${input.link}` : env.CLIENT_URL;
      const r = await sendMail(user.email, input.title, `Hi ${user.name},\n\n${input.message}\n\n${url}\n\n- Digital Heroes`);
      n.email = { status: r.status, sentAt: r.status === 'sent' ? new Date() : undefined, error: r.error };
      await n.save();
    }
    return n;
  } catch (err) {
    logger.error({ err, type: input.type }, 'notify failed');
    return null;
  }
}

/** Notify every admin (e.g. new paid order, change request). */
export async function notifyAdmins(input: Omit<NotifyInput, 'userId'>) {
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id').lean();
  await Promise.all(admins.map((a) => notify({ ...input, userId: a._id })));
}
