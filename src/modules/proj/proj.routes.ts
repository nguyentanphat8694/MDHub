import { Router } from 'express';
import multer from 'multer';
import { AppError } from '../../lib/errors.js';
import type { AuthService } from '../auth/auth.service.js';
import { createSessionGuard } from '../auth/session.guard.js';
import { ProjService } from './proj.service.js';
import { MAX_TOTAL_UPLOAD_BYTES } from './upload-validator.js';

export function createProjRouter(
  projService: ProjService,
  authService: AuthService,
  cookieSecure: boolean,
): Router {
  const router = Router();
  const requireAuth = createSessionGuard(authService, cookieSecure);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      files: 600, // allow a bit above 500 so noise filtering can happen before 500-file cap
      fileSize: 6 * 1024 * 1024, // per-file cap slightly above 5 MiB so validator returns 413 cleanly
      fieldSize: MAX_TOTAL_UPLOAD_BYTES,
    },
  });

  router.use(requireAuth);

  // PROJ-API1: POST /api/v1/orgs/:orgId/projects
  router.post('/orgs/:orgId/projects', async (req, res, next) => {
    try {
      const result = await projService.createProject(
        req.auth!.user.id,
        req.params.orgId,
        req.body ?? {},
        req.requestId,
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // PROJ-API2 (PATCH): PATCH /api/v1/projects/:projectId
  router.patch('/projects/:projectId', async (req, res, next) => {
    try {
      const result = await projService.updateProject(
        req.auth!.user.id,
        req.auth!.user.email,
        req.params.projectId,
        req.body ?? {},
        req.requestId,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // PROJ-API2 (DELETE): DELETE /api/v1/projects/:projectId
  router.delete('/projects/:projectId', async (req, res, next) => {
    try {
      await projService.deleteProject(
        req.auth!.user.id,
        req.auth!.user.email,
        req.params.projectId,
        req.requestId,
      );
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  // PROJ-API3: POST /api/v1/projects/:projectId/uploads
  router.post(
    '/projects/:projectId/uploads',
    (req, res, next) => {
      upload.array('files')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE' || err.code === 'LIMIT_FILE_COUNT') {
            next(
              new AppError(
                413,
                'upload_limit_exceeded',
                'Dung lượng hoặc số lượng tệp vượt quá giới hạn cho phép.',
              ),
            );
            return;
          }
          next(new AppError(400, 'invalid_input', err.message));
          return;
        }
        next(err);
      });
    },
    async (req, res, next) => {
      try {
        const files = (req.files as Express.Multer.File[] | undefined) ?? [];
        let manifest: string[] = [];
        try {
          const parsed = JSON.parse(String(req.body?.manifest ?? '[]'));
          if (Array.isArray(parsed)) {
            manifest = parsed;
          }
        } catch {
          throw new AppError(
            400,
            'invalid_file_path',
            'Manifest đường dẫn không hợp lệ.',
          );
        }

        const result = await projService.uploadFolder(
          req.auth!.user.id,
          req.auth!.user.email,
          req.params.projectId,
          files,
          manifest,
          req.requestId,
        );
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // PROJ-API4: GET /api/v1/projects/:projectId/uploads/current
  router.get('/projects/:projectId/uploads/current', async (req, res, next) => {
    try {
      const result = await projService.getCurrentUpload(
        req.auth!.user.id,
        req.auth!.user.email,
        req.params.projectId,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
