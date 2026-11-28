import type { Request } from 'express';
import { AuditLog } from '../models';
import { logger } from '../utils/logger';
import type { AuthUser } from '../middleware/auth';

export interface AuditInput {
  actor?: AuthUser | { id: string; role: string } | null;
  action: string;
  entityType: string;
  entityId?: unknown;
  summary?: string;
  meta?: Record<string, unknown>;
  req?: Request;
}

/** Append an audit record. Never throws - auditing must not break the business action. */
export async function audit(input: AuditInput): Promise<void> {
  try {
    await AuditLog.create({
      actor: input.actor?.id,
      actorRole: input.actor?.role ?? 'system',
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      summary: input.summary,
      meta: input.meta,
      ip: input.req?.ip,
      userAgent: input.req?.headers['user-agent'],
    });
  } catch (err) {
    logger.error({ err, action: input.action }, 'Failed to write audit log');
  }
}
