import { Router } from 'express';
import type { AuthService } from '../auth/auth.service.js';
import { createSessionGuard } from '../auth/session.guard.js';
import { OrgService } from './org.service.js';
import { ProjectAccessService } from './project-access.service.js';

export function createOrgRouter(
  orgService: OrgService,
  projectAccessService: ProjectAccessService,
  authService: AuthService,
  cookieSecure: boolean,
): Router {
  const router = Router();
  const requireAuth = createSessionGuard(authService, cookieSecure);

  router.use(requireAuth);

  // ORG-API1: GET /api/v1/workspaces
  router.get('/workspaces', async (req, res, next) => {
    try {
      const result = await orgService.getWorkspaces(
        req.auth!.user.id,
        req.auth!.user.email,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // ORG-API2: POST /api/v1/orgs
  router.post('/orgs', async (req, res, next) => {
    try {
      const result = await orgService.createOrg(
        req.auth!.user.id,
        req.auth!.user.email,
        req.body ?? {},
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // ORG-API3: GET /api/v1/orgs/:orgId
  router.get('/orgs/:orgId', async (req, res, next) => {
    try {
      const result = await orgService.getOrgDetails(
        req.auth!.user.id,
        req.params.orgId,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // ORG-API4: GET /api/v1/orgs/:orgId/members
  router.get('/orgs/:orgId/members', async (req, res, next) => {
    try {
      const result = await orgService.listMembers(
        req.auth!.user.id,
        req.params.orgId,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // ORG-API5: POST /api/v1/orgs/:orgId/members
  router.post('/orgs/:orgId/members', async (req, res, next) => {
    try {
      const result = await orgService.addMembers(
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

  // ORG-API6 (PATCH): PATCH /api/v1/orgs/:orgId/members/:memberId
  router.patch('/orgs/:orgId/members/:memberId', async (req, res, next) => {
    try {
      const result = await orgService.updateMemberRole(
        req.auth!.user.id,
        req.params.orgId,
        req.params.memberId,
        req.body ?? {},
        req.requestId,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // ORG-API6 (DELETE): DELETE /api/v1/orgs/:orgId/members/:memberId
  router.delete('/orgs/:orgId/members/:memberId', async (req, res, next) => {
    try {
      await orgService.removeMember(
        req.auth!.user.id,
        req.params.orgId,
        req.params.memberId,
        req.requestId,
      );
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  // ORG-API7: POST /api/v1/orgs/:orgId/project-shares
  router.post('/orgs/:orgId/project-shares', async (req, res, next) => {
    try {
      const result = await projectAccessService.shareProjects(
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

  // ORG-API8 (GET): GET /api/v1/orgs/:orgId/project-shares
  router.get('/orgs/:orgId/project-shares', async (req, res, next) => {
    try {
      const projectId =
        typeof req.query.project_id === 'string'
          ? req.query.project_id
          : undefined;
      const result = await projectAccessService.listShares(
        req.auth!.user.id,
        req.params.orgId,
        projectId,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // ORG-API8 (DELETE): DELETE /api/v1/orgs/:orgId/project-shares/:shareId
  router.delete(
    '/orgs/:orgId/project-shares/:shareId',
    async (req, res, next) => {
      try {
        await projectAccessService.revokeShare(
          req.auth!.user.id,
          req.params.orgId,
          req.params.shareId,
          req.requestId,
        );
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  );

  // ORG-API9: GET /api/v1/projects/:projectId/access
  router.get('/projects/:projectId/access', async (req, res, next) => {
    try {
      const resolved = await projectAccessService.resolveProjectAccess(
        req.auth!.user.id,
        req.auth!.user.email,
        req.params.projectId,
      );
      res.status(200).json({
        project: {
          id: resolved.project.id,
          name: resolved.project.name,
          slug: resolved.project.slug,
          org_name: resolved.project.org_name,
        },
        access: resolved.access,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
