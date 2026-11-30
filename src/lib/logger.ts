import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      auth?: {
        user: {
          id: string;
          email: string;
          display_name: string;
          created_at: string;
        };
        session: {
          id: string;
          expires_at: string;
        };
      };
    }
  }
}

export function requestLogger(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const start = Date.now();
  const requestId =
    (typeof req.headers['x-request-id'] === 'string' &&
      req.headers['x-request-id'].trim()) ||
    crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    if (process.env.NODE_ENV === 'test') return;
    const durationMs = Date.now() - start;
    const logEntry: Record<string, unknown> = {
      level: res.statusCode >= 500 ? 'error' : 'info',
      request_id: requestId,
      user_id: req.auth?.user.id ?? null,
      method: req.method,
      route: req.originalUrl,
      status: res.statusCode,
      duration_ms: durationMs,
    };
    console.log(JSON.stringify(logEntry));
  });

  next();
}

export function auditLog(
  event: string,
  params: {
    requestId?: string;
    actorUserId?: string | null;
    targetId?: string | null;
    details?: Record<string, unknown>;
  },
): void {
  if (process.env.NODE_ENV === 'test') return;
  console.log(
    JSON.stringify({
      level: 'audit',
      event,
      timestamp: new Date().toISOString(),
      request_id: params.requestId ?? null,
      actor_user_id: params.actorUserId ?? null,
      target_id: params.targetId ?? null,
      ...(params.details ? { details: params.details } : {}),
    }),
  );
}
