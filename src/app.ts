import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import type pg from 'pg';
import { loadConfig, type AppConfig } from './config.js';
import { csrfOriginCheck } from './lib/csrf.js';
import { errorHandler } from './lib/errors.js';
import { requestLogger } from './lib/logger.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { createOrgRouter } from './modules/org/org.routes.js';
import { OrgService } from './modules/org/org.service.js';
import { ProjectAccessService } from './modules/org/project-access.service.js';
import { LocalBlobStorage } from './modules/proj/blob-storage.js';
import { createProjRouter } from './modules/proj/proj.routes.js';
import { ProjService } from './modules/proj/proj.service.js';
import { createViewerRouter } from './modules/viewer/viewer.routes.js';
import { ViewerService } from './modules/viewer/viewer.service.js';

export function createApp(pool: pg.Pool, customConfig?: Partial<AppConfig>) {
  const config: AppConfig = { ...loadConfig(), ...customConfig };
  const app = express();

  app.use(requestLogger);
  app.use(express.json());
  app.use(cookieParser());
  app.use(csrfOriginCheck(config.appOrigin, config.nodeEnv));

  const authService = new AuthService(pool);
  const orgService = new OrgService(pool);
  const projectAccessService = new ProjectAccessService(pool);
  const storage = new LocalBlobStorage(config.storageLocalDir);
  const projService = new ProjService(pool, projectAccessService, storage);
  const viewerService = new ViewerService(pool, projectAccessService, storage);

  app.get('/api/v1/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use('/api/v1/auth', createAuthRouter(authService, config.cookieSecure));
  app.use(
    '/api/v1',
    createOrgRouter(
      orgService,
      projectAccessService,
      authService,
      config.cookieSecure,
    ),
  );
  app.use('/api/v1', createProjRouter(projService, authService, config.cookieSecure));
  app.use('/api/v1', createViewerRouter(viewerService, authService, config.cookieSecure));

  const webDistDir = path.resolve(process.cwd(), 'dist');
  const webIndexHtml = path.join(webDistDir, 'index.html');
  if (config.nodeEnv !== 'test' && fs.existsSync(webIndexHtml)) {
    app.use(express.static(webDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(webIndexHtml);
    });
  }

  app.use(errorHandler);

  return {
    app,
    authService,
    orgService,
    projectAccessService,
    projService,
    viewerService,
    storage,
    config,
  };
}
