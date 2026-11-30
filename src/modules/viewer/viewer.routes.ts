import { Router } from 'express';
import type { AuthService } from '../auth/auth.service.js';
import { createSessionGuard } from '../auth/session.guard.js';
import { ViewerService } from './viewer.service.js';

export function createViewerRouter(
  viewerService: ViewerService,
  authService: AuthService,
  cookieSecure: boolean,
): Router {
  const router = Router();
  const requireAuth = createSessionGuard(authService, cookieSecure);

  router.use(requireAuth);

  // VIEWER-API1: GET /api/v1/projects/:projectId/tree
  router.get('/projects/:projectId/tree', async (req, res, next) => {
    try {
      const result = await viewerService.getTree(
        req.auth!.user.id,
        req.auth!.user.email,
        req.params.projectId,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // VIEWER-API2: GET /api/v1/projects/:projectId/blob
  router.get('/projects/:projectId/blob', async (req, res, next) => {
    try {
      const uploadId =
        typeof req.query.upload_id === 'string'
          ? req.query.upload_id
          : undefined;
      const ifNoneMatch =
        typeof req.headers['if-none-match'] === 'string'
          ? req.headers['if-none-match']
          : undefined;

      const result = await viewerService.getMarkdownBlob(
        req.auth!.user.id,
        req.auth!.user.email,
        req.params.projectId,
        req.query.path,
        uploadId,
        ifNoneMatch,
      );

      res.setHeader('ETag', result.etag);
      res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');

      if (result.notModified) {
        res.status(304).send();
        return;
      }

      res.status(200).json(result.body);
    } catch (err) {
      next(err);
    }
  });

  // VIEWER-API3: GET /api/v1/projects/:projectId/asset
  router.get('/projects/:projectId/asset', async (req, res, next) => {
    try {
      const result = await viewerService.getAsset(
        req.auth!.user.id,
        req.auth!.user.email,
        req.params.projectId,
        req.query.path,
      );
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.status(200).send(result.buffer);
    } catch (err) {
      next(err);
    }
  });

  // VIEWER-API4: GET /api/v1/projects/:projectId/search
  router.get('/projects/:projectId/search', async (req, res, next) => {
    try {
      const result = await viewerService.searchMarkdown(
        req.auth!.user.id,
        req.auth!.user.email,
        req.params.projectId,
        req.query.q,
        req.query.limit,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
