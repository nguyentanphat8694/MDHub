import crypto from 'node:crypto';
import type pg from 'pg';
import { withTransaction } from '../../db/pool.js';
import type { OrgMemberRow, OrgRole, OrgRow } from '../../db/schema/org.js';
import { AppError } from '../../lib/errors.js';
import { auditLog } from '../../lib/logger.js';
import { claimPendingForUser, isUuid } from './project-access.service.js';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLES = new Set<OrgRole>(['owner', 'admin', 'member']);
const PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function generateSlugFromName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

export class OrgService {
  constructor(private readonly pool: pg.Pool) {}

  /**
   * ORG-R1 / ORG-API2: Create Organization and assign creator as active owner.
   */
  async createOrg(
    userId: string,
    userEmail: string,
    input: { name?: unknown; slug?: unknown },
  ) {
    const fields: Record<string, string> = {};
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const nameLen = [...name].length;
    if (nameLen < 2 || nameLen > 100) {
      fields.name = 'Tên Organization phải từ 2 đến 100 ký tự.';
    }

    const rawSlug =
      typeof input.slug === 'string' && input.slug.trim().length > 0
        ? input.slug.trim().toLowerCase()
        : generateSlugFromName(name);

    if (
      rawSlug.length < 2 ||
      rawSlug.length > 63 ||
      !SLUG_REGEX.test(rawSlug)
    ) {
      fields.slug =
        'Slug phải từ 2–63 ký tự chữ thường, số và dấu gạch ngang.';
    }

    if (Object.keys(fields).length > 0) {
      throw new AppError(
        400,
        'invalid_input',
        'Dữ liệu tạo Organization không hợp lệ.',
        { fields },
      );
    }

    const orgId = crypto.randomUUID();
    const memberId = crypto.randomUUID();
    const now = new Date();

    try {
      const org = await withTransaction(this.pool, async (client) => {
        const orgRes = await client.query<OrgRow>(
          `INSERT INTO orgs (id, name, slug, created_by, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $5)
           RETURNING *`,
          [orgId, name, rawSlug, userId, now],
        );

        await client.query(
          `INSERT INTO org_members
             (id, org_id, user_id, invited_email, role, status, invited_by, expires_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'owner', 'active', $3, NULL, $5, $5)`,
          [memberId, orgId, userId, userEmail.trim().toLowerCase(), now],
        );

        return orgRes.rows[0];
      });

      return {
        organization: {
          id: org.id,
          name: org.name,
          slug: org.slug,
          my_role: 'owner' as OrgRole,
          created_at: org.created_at.toISOString(),
        },
      };
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') {
        throw new AppError(
          409,
          'org_slug_taken',
          'Slug Organization này đã được sử dụng.',
          { field: 'slug' },
        );
      }
      throw err;
    }
  }

  /**
   * ORG-R2 / ORG-R4 / ORG-R8 / ORG-API1: Claim pending invites/shares and return workspaces.
   */
  async getWorkspaces(userId: string, userEmail: string) {
    return withTransaction(this.pool, async (client) => {
      await claimPendingForUser(client, userId, userEmail);

      const orgsRes = await client.query<{
        id: string;
        name: string;
        slug: string;
        my_role: OrgRole;
        project_count: string;
      }>(
        `SELECT o.id, o.name, o.slug, om.role AS my_role,
                COUNT(p.id)::text AS project_count
         FROM org_members om
         JOIN orgs o ON o.id = om.org_id
         LEFT JOIN projects p ON p.org_id = o.id
         WHERE om.user_id = $1 AND om.status = 'active'
         GROUP BY o.id, o.name, o.slug, om.role, o.created_at
         ORDER BY o.created_at ASC`,
        [userId],
      );

      const sharedRes = await client.query<{
        id: string;
        name: string;
        slug: string;
        org_name: string;
        permission: 'viewer';
        shared_at: Date;
      }>(
        `SELECT p.id, p.name, p.slug, o.name AS org_name,
                ps.permission, ps.created_at AS shared_at
         FROM project_shares ps
         JOIN projects p ON p.id = ps.project_id
         JOIN orgs o ON o.id = p.org_id
         WHERE ps.user_id = $1
           AND ps.status = 'active'
           AND NOT EXISTS (
             SELECT 1 FROM org_members om
             WHERE om.org_id = p.org_id
               AND om.user_id = $1
               AND om.status = 'active'
           )
         ORDER BY ps.created_at DESC`,
        [userId],
      );

      return {
        organizations: orgsRes.rows.map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          my_role: r.my_role,
          project_count: Number(r.project_count),
        })),
        shared_projects: sharedRes.rows.map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          org_name: r.org_name,
          permission: r.permission,
          shared_at: r.shared_at.toISOString(),
        })),
      };
    });
  }

  /**
   * ORG-R6 / ORG-R9 / ORG-API3: Get Organization detail and all its projects (only for active org members).
   */
  async getOrgDetails(userId: string, orgIdOrSlug: string) {
    const byId = isUuid(orgIdOrSlug);
    const orgRes = await this.pool.query<{
      id: string;
      name: string;
      slug: string;
      my_role: OrgRole;
    }>(
      `SELECT o.id, o.name, o.slug, om.role AS my_role
       FROM orgs o
       JOIN org_members om ON om.org_id = o.id
       WHERE ${byId ? 'o.id = $1' : 'o.slug = $1'}
         AND om.user_id = $2
         AND om.status = 'active'`,
      [orgIdOrSlug, userId],
    );

    const org = orgRes.rows[0];
    if (!org) {
      throw new AppError(404, 'not_found', 'Không tìm thấy Organization.');
    }

    const projectsRes = await this.pool.query<{
      id: string;
      name: string;
      slug: string;
      description: string | null;
      updated_at: Date;
    }>(
      `SELECT id, name, slug, description, updated_at
       FROM projects
       WHERE org_id = $1
       ORDER BY created_at DESC`,
      [org.id],
    );

    return {
      organization: org,
      projects: projectsRes.rows.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        description: p.description,
        updated_at: p.updated_at.toISOString(),
      })),
    };
  }

  /**
   * ORG-R6 / ORG-R9 / ORG-API4: List org members & pending invites.
   */
  async listMembers(userId: string, orgId: string) {
    if (!isUuid(orgId)) {
      throw new AppError(404, 'not_found', 'Không tìm thấy Organization.');
    }

    const actorRes = await this.pool.query<{ role: OrgRole }>(
      `SELECT role FROM org_members
       WHERE org_id = $1 AND user_id = $2 AND status = 'active'`,
      [orgId, userId],
    );
    if (!actorRes.rows[0]) {
      throw new AppError(404, 'not_found', 'Không tìm thấy Organization.');
    }

    const res = await this.pool.query<{
      id: string;
      user_id: string | null;
      invited_email: string;
      display_name: string | null;
      role: OrgRole;
      status: string;
      expires_at: Date | null;
      created_at: Date;
    }>(
      `SELECT om.id, om.user_id, om.invited_email, u.display_name,
              om.role, om.status, om.expires_at, om.created_at
       FROM org_members om
       LEFT JOIN users u ON u.id = om.user_id
       WHERE om.org_id = $1
       ORDER BY om.created_at ASC`,
      [orgId],
    );

    return {
      data: res.rows.map((r) => ({
        id: r.id,
        user_id: r.user_id,
        email: r.invited_email,
        display_name: r.display_name,
        role: r.role,
        status: r.status,
        expires_at: r.expires_at ? r.expires_at.toISOString() : null,
        created_at: r.created_at.toISOString(),
      })),
    };
  }

  /**
   * ORG-R3 / ORG-R4 / ORG-R10 / ORG-API5: Add 1..50 emails to Org.
   */
  async addMembers(
    actorUserId: string,
    orgId: string,
    input: { emails?: unknown; role?: unknown },
    requestId?: string,
  ) {
    if (!isUuid(orgId)) {
      throw new AppError(404, 'not_found', 'Không tìm thấy Organization.');
    }

    const rawEmails = Array.isArray(input.emails)
      ? input.emails
          .filter((x): x is string => typeof x === 'string')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean)
      : [];
    const emails = [...new Set(rawEmails)];
    const role = typeof input.role === 'string' ? (input.role as OrgRole) : null;

    const fields: Record<string, string> = {};
    if (
      emails.length < 1 ||
      emails.length > 50 ||
      emails.some((e) => e.length > 254 || !EMAIL_REGEX.test(e))
    ) {
      fields.emails = 'Danh sách email không hợp lệ (1–50 email).';
    }
    if (!role || !VALID_ROLES.has(role)) {
      fields.role = 'Vai trò phải là owner, admin hoặc member.';
    }
    if (Object.keys(fields).length > 0) {
      throw new AppError(
        400,
        'invalid_input',
        'Dữ liệu thêm thành viên không hợp lệ.',
        { fields },
      );
    }

    const added = await withTransaction(this.pool, async (client) => {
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
          'Bạn không có quyền thêm thành viên.',
        );
      }
      if (actor.role === 'admin' && role === 'owner') {
        throw new AppError(
          403,
          'insufficient_org_role',
          'Quản trị viên không thể gán vai trò owner.',
        );
      }

      // Check existing active members (ORG-R4)
      const activeDupRes = await client.query<{ invited_email: string }>(
        `SELECT invited_email FROM org_members
         WHERE org_id = $1 AND invited_email = ANY($2) AND status = 'active'`,
        [orgId, emails],
      );
      if (activeDupRes.rowCount && activeDupRes.rowCount > 0) {
        throw new AppError(
          409,
          'already_org_member',
          'Người dùng này đã là thành viên của Organization.',
          { email: activeDupRes.rows[0].invited_email },
        );
      }

      const usersRes = await client.query<{ id: string; email: string }>(
        `SELECT id, email FROM users WHERE email = ANY($1)`,
        [emails],
      );
      const userByEmail = new Map(usersRes.rows.map((u) => [u.email, u.id]));

      const now = new Date();
      const pendingExpiresAt = new Date(now.getTime() + PENDING_TTL_MS);
      const results: Array<{
        id: string;
        email: string;
        role: OrgRole;
        status: string;
      }> = [];

      for (const email of emails) {
        const targetUserId = userByEmail.get(email) ?? null;
        const status = targetUserId ? 'active' : 'pending';
        const expiresAt = targetUserId ? null : pendingExpiresAt;

        const existingRes = await client.query<OrgMemberRow>(
          `SELECT * FROM org_members WHERE org_id = $1 AND invited_email = $2`,
          [orgId, email],
        );

        let memberRow: OrgMemberRow;
        if (existingRes.rows[0]) {
          const upd = await client.query<OrgMemberRow>(
            `UPDATE org_members
             SET user_id = $1, role = $2, status = $3, invited_by = $4,
                 expires_at = $5, updated_at = $6
             WHERE id = $7
             RETURNING *`,
            [
              targetUserId,
              role,
              status,
              actorUserId,
              expiresAt,
              now,
              existingRes.rows[0].id,
            ],
          );
          memberRow = upd.rows[0];
        } else {
          const memberId = crypto.randomUUID();
          const ins = await client.query<OrgMemberRow>(
            `INSERT INTO org_members
               (id, org_id, user_id, invited_email, role, status, invited_by, expires_at, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
             RETURNING *`,
            [
              memberId,
              orgId,
              targetUserId,
              email,
              role,
              status,
              actorUserId,
              expiresAt,
              now,
            ],
          );
          memberRow = ins.rows[0];
        }

        // ORG-R10: If user became active org member, revoke any direct project shares in this org
        if (status === 'active' && targetUserId) {
          await client.query(
            `UPDATE project_shares
             SET status = 'revoked', revoked_at = now(), updated_at = now()
             WHERE org_id = $1
               AND (user_id = $2 OR shared_email = $3)
               AND status IN ('active', 'pending')`,
            [orgId, targetUserId, email],
          );
        }

        results.push({
          id: memberRow.id,
          email: memberRow.invited_email,
          role: memberRow.role,
          status: memberRow.status,
        });
      }

      return results;
    });

    auditLog('org.members_added', {
      requestId,
      actorUserId,
      targetId: orgId,
      details: { count: added.length, role },
    });

    return { added };
  }

  /**
   * ORG-R5 / ORG-API6 (PATCH): Update member role with last-owner lock.
   */
  async updateMemberRole(
    actorUserId: string,
    orgId: string,
    memberId: string,
    input: { role?: unknown },
    requestId?: string,
  ) {
    if (!isUuid(orgId) || !isUuid(memberId)) {
      throw new AppError(404, 'not_found', 'Không tìm thấy thành viên.');
    }

    const newRole =
      typeof input.role === 'string' ? (input.role as OrgRole) : null;
    if (!newRole || !VALID_ROLES.has(newRole)) {
      throw new AppError(400, 'invalid_input', 'Vai trò không hợp lệ.', {
        fields: { role: 'Vai trò phải là owner, admin hoặc member.' },
      });
    }

    const updated = await withTransaction(this.pool, async (client) => {
      const actorRes = await client.query<{ role: OrgRole }>(
        `SELECT role FROM org_members
         WHERE org_id = $1 AND user_id = $2 AND status = 'active'`,
        [orgId, actorUserId],
      );
      const actor = actorRes.rows[0];
      if (!actor) {
        throw new AppError(404, 'not_found', 'Không tìm thấy Organization.');
      }
      if (actor.role !== 'owner') {
        throw new AppError(
          403,
          'insufficient_org_role',
          'Chỉ owner mới được thay đổi vai trò thành viên.',
        );
      }

      // Lock active owners to prevent concurrent last-owner demotion (ORG-R5)
      const ownersRes = await client.query<{ id: string }>(
        `SELECT id FROM org_members
         WHERE org_id = $1 AND role = 'owner' AND status = 'active'
         FOR UPDATE`,
        [orgId],
      );

      const targetRes = await client.query<OrgMemberRow>(
        `SELECT * FROM org_members WHERE id = $1 AND org_id = $2`,
        [memberId, orgId],
      );
      const target = targetRes.rows[0];
      if (!target) {
        throw new AppError(404, 'not_found', 'Không tìm thấy thành viên.');
      }

      if (
        target.status === 'active' &&
        target.role === 'owner' &&
        newRole !== 'owner' &&
        (ownersRes.rowCount ?? 0) <= 1
      ) {
        throw new AppError(
          409,
          'last_org_owner',
          'Cần gán ít nhất một Owner khác trước khi hạ quyền hoặc rời Organization.',
        );
      }

      const res = await client.query<OrgMemberRow>(
        `UPDATE org_members SET role = $1, updated_at = now()
         WHERE id = $2 RETURNING *`,
        [newRole, memberId],
      );
      return res.rows[0];
    });

    auditLog('org.member_role_updated', {
      requestId,
      actorUserId,
      targetId: memberId,
      details: { org_id: orgId, role: newRole },
    });

    return {
      member: {
        id: updated.id,
        role: updated.role,
        status: updated.status,
      },
    };
  }

  /**
   * ORG-R5 / ORG-API6 (DELETE): Remove member with role matrix & last-owner lock.
   */
  async removeMember(
    actorUserId: string,
    orgId: string,
    memberId: string,
    requestId?: string,
  ): Promise<void> {
    if (!isUuid(orgId) || !isUuid(memberId)) {
      throw new AppError(404, 'not_found', 'Không tìm thấy thành viên.');
    }

    await withTransaction(this.pool, async (client) => {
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
          'Bạn không có quyền xóa thành viên.',
        );
      }

      // Lock active owners to prevent concurrent last-owner removal (ORG-R5)
      const ownersRes = await client.query<{ id: string }>(
        `SELECT id FROM org_members
         WHERE org_id = $1 AND role = 'owner' AND status = 'active'
         FOR UPDATE`,
        [orgId],
      );

      const targetRes = await client.query<OrgMemberRow>(
        `SELECT * FROM org_members WHERE id = $1 AND org_id = $2`,
        [memberId, orgId],
      );
      const target = targetRes.rows[0];
      if (!target) {
        throw new AppError(404, 'not_found', 'Không tìm thấy thành viên.');
      }

      if (actor.role === 'admin') {
        if (target.role === 'owner' || target.role === 'admin') {
          throw new AppError(
            403,
            'insufficient_org_role',
            'Quản trị viên không thể xóa owner hoặc admin khác.',
          );
        }
      }

      if (
        target.status === 'active' &&
        target.role === 'owner' &&
        (ownersRes.rowCount ?? 0) <= 1
      ) {
        throw new AppError(
          409,
          'last_org_owner',
          'Cần gán ít nhất một Owner khác trước khi hạ quyền hoặc rời Organization.',
        );
      }

      await client.query(`DELETE FROM org_members WHERE id = $1`, [memberId]);
    });

    auditLog('org.member_removed', {
      requestId,
      actorUserId,
      targetId: memberId,
      details: { org_id: orgId },
    });
  }
}
