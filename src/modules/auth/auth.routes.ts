import { Router } from 'express';
import {
  AuthService,
  SESSION_COOKIE_NAME,
  type RequestMeta,
} from './auth.service.js';
import {
  clearSessionCookie,
  createSessionGuard,
  setSessionCookie,
} from './session.guard.js';

function extractMeta(req: {
  requestId?: string;
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
}): RequestMeta {
  const ua = req.headers['user-agent'];
  return {
    requestId: req.requestId,
    userAgent: typeof ua === 'string' ? ua : null,
    ipAddress: req.ip ?? null,
  };
}

export function createAuthRouter(
  authService: AuthService,
  cookieSecure: boolean,
): Router {
  const router = Router();
  const requireAuth = createSessionGuard(authService, cookieSecure);

  // AUTH-API1: POST /api/v1/auth/register
  router.post('/register', async (req, res, next) => {
    try {
      const result = await authService.register(
        req.body ?? {},
        extractMeta(req),
      );
      setSessionCookie(res, result.rawToken, cookieSecure);
      res.status(201).json({ user: result.user });
    } catch (err) {
      next(err);
    }
  });

  // AUTH-API2: POST /api/v1/auth/login
  router.post('/login', async (req, res, next) => {
    try {
      const result = await authService.login(req.body ?? {}, extractMeta(req));
      setSessionCookie(res, result.rawToken, cookieSecure);
      res.status(200).json({ user: result.user });
    } catch (err) {
      next(err);
    }
  });

  // AUTH-API3: GET /api/v1/auth/me
  router.get('/me', requireAuth, (req, res) => {
    res.status(200).json({
      user: req.auth!.user,
      session: req.auth!.session,
    });
  });

  // AUTH-API4: POST /api/v1/auth/logout (idempotent)
  router.post('/logout', async (req, res, next) => {
    try {
      const rawToken =
        typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
          ? req.cookies[SESSION_COOKIE_NAME]
          : undefined;
      await authService.logout(rawToken, extractMeta(req));
      clearSessionCookie(res, cookieSecure);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  // AUTH-API5: POST /api/v1/auth/password
  router.post('/password', requireAuth, async (req, res, next) => {
    try {
      const result = await authService.changePassword(
        req.auth!.user.id,
        req.auth!.session.id,
        req.body ?? {},
        extractMeta(req),
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
