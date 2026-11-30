import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../lib/errors.js';
import {
  AuthService,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from './auth.service.js';

export function setSessionCookie(
  res: Response,
  rawToken: string,
  cookieSecure: boolean,
  maxAgeMs: number = SESSION_TTL_MS,
): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res: Response, cookieSecure: boolean): void {
  res.cookie(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

/**
 * AUTH-R4: Session authentication guard.
 * Reads `mdhub_sid`, validates session & active user, slides expiration if < 29d remaining,
 * and attaches `req.auth = { user, session }`.
 */
export function createSessionGuard(
  authService: AuthService,
  cookieSecure: boolean,
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const rawToken =
        typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
          ? req.cookies[SESSION_COOKIE_NAME]
          : '';

      if (!rawToken) {
        clearSessionCookie(res, cookieSecure);
        next(new AppError(401, 'unauthenticated', 'Vui lòng đăng nhập để tiếp tục.'));
        return;
      }

      const auth = await authService.authenticateSession(rawToken);
      if (!auth) {
        clearSessionCookie(res, cookieSecure);
        next(
          new AppError(
            401,
            'unauthenticated',
            'Phiên đăng nhập đã hết hạn hoặc bị thu hồi.',
          ),
        );
        return;
      }

      if (auth.renewed) {
        const remainingMs = Math.max(0, auth.expiresAt.getTime() - Date.now());
        setSessionCookie(res, rawToken, cookieSecure, remainingMs);
      }

      req.auth = {
        user: auth.user,
        session: auth.session,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
