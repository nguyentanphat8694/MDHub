import crypto from 'node:crypto';
import type pg from 'pg';
import { withTransaction } from '../../db/pool.js';
import type {
  EffectiveProjectRole,
  OrgRole,
  ProjectShareRow,
} from '../../db/schema/org.js';
import { AppError } from '../../lib/errors.js';
import { auditLog } from '../../lib/logger.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export interface ProjectAccessResult {
  project: {
    id: string;
    name: string;
    slug: string;
    org_id: string;
    org_name: string;
    description: string | null;
    active_upload_id: string | null;
    entry_file_path: string | null;
  };
  access: {
    source: 'org_member' | 'direct_share';
    effective_role: EffectiveProjectRole;
    can_view: boolean;
    can_edit: boolean;
    can_manage_shares: boolean;
  };
}

/**
 * Claims any unexpired pending org_members and project_shares matching userEmail (ORG-R4, ORG-R8, ORG-R10).
 */
export async function claimPendingForUser(
  client: pg.PoolClient | pg.Pool,
  userId: string,
  userEmail: string,
): Promise<void> {
  const normalizedEmail = userEmail.trim().toLowerCase();

  // 1. Claim pending org memberships
  const claimedOrgs = await client.query<{ org_id: string }>(
    `UPDATE org_members
     SET user_id = $1, status = 'active', expires_at = NULL, updated_at = now()
     WHERE invited_email = $2
       AND status = 'pending'
       AND expires_at > now()
     RETURNING org_id`,
    [userId, normalizedEmail],
  );

  // ORG-R10: Revoke direct project shares in any org where user just became an active member
  if (claimedOrgs.rowCount && claimedOrgs.rowCount > 0) {
    const orgIds = claimedOrgs.rows.map((r) => r.org_id);
    await client.query(
      `UPDATE project_shares
       SET status = 'revoked', revoked_at = now(), updated_at = now()
       WHERE org_id = ANY($1)
         AND (user_id = $2 OR shared_email = $3)
         AND status IN ('active', 'pending')`,
      [orgIds, userId, normalizedEmail],
    );
  }

  // 2. Claim pending direct project shares (excluding orgs where user is already an active member)
  await client.query(
    `UPDATE project_shares ps
     SET user_id = $1, status = 'active', expires_at = NULL, updated_at = now()
     WHERE ps.shared_email = $2
       AND ps.status = 'pending'
       AND ps.expires_at > now()
       AND NOT EXISTS (
         SELECT 1 FROM org_members om
         WHERE om.org_id = ps.org_id
           AND om.user_id = $1
           AND om.status = 'active'
       )`,
    [userId, normalizedEmail],
  );
}

export class ProjectAccessService {
  constructor(private readonly pool: pg.Pool) {}

  /**
   * Single shared guard used by ORG, PROJ, and VIEWER (ADR-001, ORG-R6, ORG-R9, ORG-R10).
   * Throws 404 not_found if the user has neither active org membership nor active direct share.
   */
  async resolveProjectAccess(
    userId: string,
    userEmail: string,
    projectId: string,
  ): Promise<ProjectAccessResult> {
    if (!isUuid(projectId)) {
      throw new AppError(404, 'not_found', 'Không tìm thấy Project.');
    }

    await claimPendingForUser(this.pool, userId, userEmail);

    const projRes = await this.pool.query<{
      id: string;
      name: string;
      slug: string;
      org_id: string;
      org_name: string;
      description: string | null;
      active_upload_id: string | null;
      entry_file_path: string | null;
    }>(
      `SELECT p.id, p.name, p.slug, p.org_id, o.name AS org_name,
              p.description, p.active_upload_id, p.entry_file_path
       FROM projects p
       JOIN orgs o ON o.id = p.org_id
       WHERE p.id = $1`,
      [projectId],
    );

    const project = projRes.rows[0];
    if (!project) {
      throw new AppError(404, 'not_found', 'Không tìm thấy Project.');
    }

    // Layer 1: Active Org Membership (ORG-R6)
    const memberRes = await this.pool.query<{ role: OrgRole }>(
      `SELECT role FROM org_members
       WHERE org_id = $1 AND user_id = $2 AND status = 'active'`,
      [project.org_id, userId],
    );

    if (memberRes.rows[0]) {
      const role = memberRes.rows[0].role;
      const canEdit = role === 'owner' || role === 'admin';
      return {
        project,
        access: {
          source: 'org_member',
          effective_role: role,
          can_view: true,
          can_edit: canEdit,
          can_manage_shares: canEdit,
        },
      };
    }

    // Layer 2: Active Direct Project Share (ORG-R9)
    const shareRes = await this.pool.query<{ id: string }>(
      `SELECT id FROM project_shares
       WHERE project_id = $1 AND user_id = $2 AND status = 'active'`,
      [projectId, userId],
    );

    if (shareRes.rows[0]) {
      return {
        project,
        access: {
          source: 'direct_share',
          effective_role: 'viewer',
          can_view: true,
          can_edit: false,
          can_manage_shares: false,
        },
      };
    }

    throw new AppError(404, 'not_found', 'Không tìm thấy Project.');
  }

  /**
   * ORG-R7 & ORG-R8: Batch-share 1..50 projects in orgId to 1..50 external emails atomically.
   */
  async shareProjects(
    actorUserId: string,
    orgId: string,
    input: { project_ids?: unknown; emails?: unknown },
    requestId?: string,
  ): Promise<{
    shares: Array<{
      id: string;
      project_id: string;
      shared_email: string;
      permission: 'viewer';
      status: 'active' | 'pending';
      expires_at: string | null;
    }>;
  }> {
    if (!isUuid(orgId)) {
      throw new AppError(404, 'not_found', 'Không tìm thấy Organization.');
    }

    const rawProjectIds = Array.isArray(input.project_ids)
      ? input.project_ids.filter((x): x is string => typeof x === 'string')
      : [];
    const projectIds = [...new Set(rawProjectIds)];

    const rawEmails = Array.isArray(input.emails)
      ? input.emails
          .filter((x): x is string => typeof x === 'string')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean)
      : [];
    const emails = [...new Set(rawEmails)];

    const fields: Record<string, string> = {};
    if (projectIds.length < 1 || projectIds.length > 50) {
      fields.project_ids = 'Phải chọn từ 1 đến 50 Project.';
    }
    if (
      emails.length < 1 ||
      emails.length > 50 ||
      emails.some((e) => e.length > 254 || !EMAIL_REGEX.test(e))
    ) {
      fields.emails = 'Danh sách email không hợp lệ (1–50 email).';
    }
    if (Object.keys(fields).length > 0) {
      throw new AppError(400, 'invalid_input', 'Dữ liệu chia sẻ không hợp lệ.', {
        fields,
      });
    }

    const createdShares = await withTransaction(this.pool, async (client) => {
      // Check actor org membership & role
      const actorRes = await client.query<{ role: OrgRole }>(
        `SELECT role FROM org_members
         WHERE org_id = $1 AND user_id = $2 AND status = 'active'`,
        [orgId, actorUserId],
      );
      const actor = actorRes.rows[0];
      if (!actor) {
        throw new AppError(404, 'not_found', 'Không tìm thấy Organization.');
      }
      if (actor.role === 'member') {
        throw new AppError(
          403,
          'insufficient_org_role',
          'Bạn không có quyền chia sẻ Project.',
        );
      }

      // Check all projectIds are valid UUIDs and belong to orgId (ORG-R7)
      if (projectIds.some((id) => !isUuid(id))) {
        throw new AppError(
          400,
          'project_not_in_org',
          'Có Project không thuộc Organization này.',
        );
      }
      const projCountRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM projects
         WHERE id = ANY($1) AND org_id = $2`,
        [projectIds, orgId],
      );
      if (Number(projCountRes.rows[0].cnt) !== projectIds.length) {
        throw new AppError(
          400,
          'project_not_in_org',
          'Có Project không tồn tại hoặc không thuộc Organization này.',
        );
      }

      // Check if any email is already an active member of orgId (ORG-R7)
      const existingMemberRes = await client.query<{ invited_email: string }>(
        `SELECT invited_email FROM org_members
         WHERE org_id = $1 AND invited_email = ANY($2) AND status = 'active'`,
        [orgId, emails],
      );
      if (existingMemberRes.rowCount && existingMemberRes.rowCount > 0) {
        throw new AppError(
          409,
          'user_already_in_org',
          'Email nhận đang là thành viên của Organization.',
          { email: existingMemberRes.rows[0].invited_email },
        );
      }

      // Lookup existing users for emails
      const usersRes = await client.query<{ id: string; email: string }>(
        `SELECT id, email FROM users WHERE email = ANY($1)`,
        [emails],
      );
      const userByEmail = new Map(
        usersRes.rows.map((u) => [u.email, u.id]),
      );

      const now = new Date();
      const pendingExpiresAt = new Date(now.getTime() + PENDING_TTL_MS);
      const results: Array<{
        id: string;
        project_id: string;
        shared_email: string;
        permission: 'viewer';
        status: 'active' | 'pending';
        expires_at: string | null;
      }> = [];

      for (const projectId of projectIds) {
        for (const email of emails) {
          const targetUserId = userByEmail.get(email) ?? null;
          const targetStatus: 'active' | 'pending' = targetUserId
            ? 'active'
            : 'pending';
          const expiresAt = targetUserId ? null : pendingExpiresAt;

          const existingShareRes = await client.query<ProjectShareRow>(
            `SELECT * FROM project_shares
             WHERE project_id = $1 AND shared_email = $2 AND status IN ('active', 'pending')`,
            [projectId, email],
          );

          const existing = existingShareRes.rows[0];
          if (existing) {
            if (existing.status === 'active') {
              // Idempotent (ORG-R8)
              results.push({
                id: existing.id,
                project_id: existing.project_id,
                shared_email: existing.shared_email,
                permission: 'viewer',
                status: 'active',
                expires_at: null,
              });
            } else {
              const upd = await client.query<ProjectShareRow>(
                `UPDATE project_shares
                 SET user_id = $1, status = $2, expires_at = $3, granted_by = $4, updated_at = $5
                 WHERE id = $6
                 RETURNING *`,
                [
                  targetUserId,
                  targetStatus,
                  expiresAt,
                  actorUserId,
                  now,
                  existing.id,
                ],
              );
              const row = upd.rows[0];
              results.push({
                id: row.id,
                project_id: row.project_id,
                shared_email: row.shared_email,
                permission: 'viewer',
                status: row.status as 'active' | 'pending',
                expires_at: row.expires_at ? row.expires_at.toISOString() : null,
              });
            }
          } else {
            const shareId = crypto.randomUUID();
            const ins = await client.query<ProjectShareRow>(
              `INSERT INTO project_shares
                 (id, project_id, org_id, user_id, shared_email, permission, status, granted_by, expires_at, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, 'viewer', $6, $7, $8, $9, $9)
               RETURNING *`,
              [
                shareId,
                projectId,
                orgId,
                targetUserId,
                email,
                targetStatus,
                actorUserId,
                expiresAt,
                now,
              ],
            );
            const row = ins.rows[0];
            results.push({
              id: row.id,
              project_id: row.project_id,
              shared_email: row.shared_email,
              permission: 'viewer',
              status: row.status as 'active' | 'pending',
              expires_at: row.expires_at ? row.expires_at.toISOString() : null,
            });
          }
        }
      }

      return results;
    });

    auditLog('org.project_shares_granted', {
      requestId,
      actorUserId,
      targetId: orgId,
      details: { count: createdShares.length },
    });

    return { shares: createdShares };
  }

  /**
   * ORG-API8 (GET): List active and pending project shares in orgId.
   */
  async listShares(
    actorUserId: string,
    orgId: string,
    projectIdFilter?: string,
  ): Promise<{
    data: Array<{
      id: string;
      project_id: string;
      project_name: string;
      shared_email: string;
      status: string;
      granted_at: string;
      expires_at: string | null;
    }>;
  }> {
    if (!isUuid(orgId)) {
      throw new AppError(404, 'not_found', 'Không tìm thấy Organization.');
    }

    const actorRes = await this.pool.query<{ role: OrgRole }>(
      `SELECT role FROM org_members
       WHERE org_id = $1 AND user_id = $2 AND status = 'active'`,
      [orgId, actorUserId],
    );
    const actor = actorRes.rows[0];
    if (!actor) {
      throw new AppError(404, 'not_found', 'Không tìm thấy Organization.');
    }
    if (actor.role === 'member') {
      throw new AppError(
        403,
        'insufficient_org_role',
        'Bạn không có quyền xem danh sách chia sẻ ngoài.',
      );
    }

    const params: unknown[] = [orgId];
    let filterSql = '';
    if (projectIdFilter) {
      if (!isUuid(projectIdFilter)) {
        return { data: [] };
      }
      params.push(projectIdFilter);
      filterSql = ` AND ps.project_id = $2`;
    }

    const res = await this.pool.query<{
      id: string;
      project_id: string;
      project_name: string;
      shared_email: string;
      status: string;
      created_at: Date;
      expires_at: Date | null;
    }>(
      `SELECT ps.id, ps.project_id, p.name AS project_name, ps.shared_email,
              ps.status, ps.created_at, ps.expires_at
       FROM project_shares ps
       JOIN projects p ON p.id = ps.project_id
       WHERE ps.org_id = $1 AND ps.status IN ('active', 'pending')${filterSql}
       ORDER BY ps.created_at DESC`,
      params,
    );

    return {
      data: res.rows.map((r) => ({
        id: r.id,
        project_id: r.project_id,
        project_name: r.project_name,
        shared_email: r.shared_email,
        status: r.status,
        granted_at: r.created_at.toISOString(),
        expires_at: r.expires_at ? r.expires_at.toISOString() : null,
      })),
    };
  }

  /**
   * ORG-R10 / ORG-API8 (DELETE): Revoke a project share immediately.
   */
  async revokeShare(
    actorUserId: string,
    orgId: string,
    shareId: string,
    requestId?: string,
  ): Promise<void> {
    if (!isUuid(orgId) || !isUuid(shareId)) {
      throw new AppError(404, 'not_found', 'Không tìm thấy bản ghi chia sẻ.');
    }

    const actorRes = await this.pool.query<{ role: OrgRole }>(
      `SELECT role FROM org_members
       WHERE org_id = $1 AND user_id = $2 AND status = 'active'`,
      [orgId, actorUserId],
    );
    const actor = actorRes.rows[0];
    if (!actor) {
      throw new AppError(404, 'not_found', 'Không tìm thấy Organization.');
    }
    if (actor.role === 'member') {
      throw new AppError(
        403,
        'insufficient_org_role',
        'Bạn không có quyền thu hồi chia sẻ.',
      );
    }

    const res = await this.pool.query(
      `UPDATE project_shares
       SET status = 'revoked', revoked_at = now(), updated_at = now()
       WHERE id = $1 AND org_id = $2 AND status IN ('active', 'pending')`,
      [shareId, orgId],
    );

    if (!res.rowCount || res.rowCount === 0) {
      throw new AppError(404, 'not_found', 'Không tìm thấy bản ghi chia sẻ.');
    }

    auditLog('org.project_share_revoked', {
      requestId,
      actorUserId,
      targetId: shareId,
      details: { org_id: orgId },
    });
  }
}
