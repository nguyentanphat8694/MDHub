import crypto from 'node:crypto';
import type pg from 'pg';
import { withTransaction } from '../../db/pool.js';
import type { OrgRole, ProjectRow } from '../../db/schema/org.js';
import type { ProjectUploadRow } from '../../db/schema/proj.js';
import { AppError } from '../../lib/errors.js';
import { auditLog } from '../../lib/logger.js';
import { isUuid, ProjectAccessService } from '../org/project-access.service.js';
import type { BlobStorage } from './blob-storage.js';
import { validateAndNormalizeUpload } from './upload-validator.js';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function generateSlugFromName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

/**
 * PROJ-R6: Priority order for default entry_file_path:
 * 1) Existing entry_file_path if still present in new upload
 * 2) Root README.md (case-insensitive)
 * 3) Root index.md (case-insensitive)
 * 4) First markdown path in POSIX lexicographical order
 */
export function selectEntryFilePath(
  currentEntryPath: string | null,
  readablePaths: string[],
): string | null {
  if (readablePaths.length === 0) return null;
  if (currentEntryPath && readablePaths.includes(currentEntryPath)) {
    return currentEntryPath;
  }
  const readme = readablePaths.find((p) => p.toLowerCase() === 'readme.md');
  if (readme) return readme;

  const index = readablePaths.find((p) => p.toLowerCase() === 'index.md');
  if (index) return index;

  const mdOnly = readablePaths.filter((p) => /\.(md|markdown)$/i.test(p));
  const pool = mdOnly.length > 0 ? mdOnly : readablePaths;
  return [...pool].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))[0];
}

export class ProjService {
  constructor(
    private readonly pool: pg.Pool,
    private readonly accessService: ProjectAccessService,
    private readonly storage: BlobStorage,
  ) {}

  /**
   * PROJ-R1 / PROJ-API1: Create project inside an Organization (owner/admin only).
   */
  async createProject(
    actorUserId: string,
    orgId: string,
    input: { name?: unknown; slug?: unknown; description?: unknown },
    requestId?: string,
  ) {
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
        'Thành viên member không có quyền tạo Project.',
      );
    }

    const fields: Record<string, string> = {};
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const nameLen = [...name].length;
    if (nameLen < 1 || nameLen > 120) {
      fields.name = 'Tên Project phải từ 1 đến 120 ký tự.';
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

    let description: string | null = null;
    if (input.description !== undefined && input.description !== null) {
      if (typeof input.description !== 'string') {
        fields.description = 'Mô tả không hợp lệ.';
      } else {
        const trimmed = input.description.trim();
        if ([...trimmed].length > 500) {
          fields.description = 'Mô tả không được vượt quá 500 ký tự.';
        } else {
          description = trimmed.length > 0 ? trimmed : null;
        }
      }
    }

    if (Object.keys(fields).length > 0) {
      throw new AppError(400, 'invalid_input', 'Dữ liệu tạo Project không hợp lệ.', {
        fields,
      });
    }

    const id = crypto.randomUUID();
    const now = new Date();

    try {
      const res = await this.pool.query<ProjectRow>(
        `INSERT INTO projects
           (id, org_id, name, slug, description, active_upload_id, entry_file_path, created_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NULL, NULL, $6, $7, $7)
         RETURNING *`,
        [id, orgId, name, rawSlug, description, actorUserId, now],
      );
      const p = res.rows[0];

      auditLog('proj.created', {
        requestId,
        actorUserId,
        targetId: p.id,
        details: { org_id: orgId },
      });

      return {
        project: {
          id: p.id,
          org_id: p.org_id,
          name: p.name,
          slug: p.slug,
          description: p.description,
          active_upload_id: p.active_upload_id,
          entry_file_path: p.entry_file_path,
          created_at: p.created_at.toISOString(),
        },
      };
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') {
        throw new AppError(
          409,
          'project_slug_taken',
          'Slug Project này đã tồn tại trong Organization.',
          { field: 'slug' },
        );
      }
      throw err;
    }
  }

  /**
   * PROJ-R2 / PROJ-API2 (PATCH): Update project name, description, or entry_file_path.
   */
  async updateProject(
    actorUserId: string,
    actorEmail: string,
    projectId: string,
    input: { name?: unknown; description?: unknown; entry_file_path?: unknown },
    requestId?: string,
  ) {
    const resolved = await this.accessService.resolveProjectAccess(
      actorUserId,
      actorEmail,
      projectId,
    );
    if (resolved.access.source === 'direct_share') {
      throw new AppError(404, 'not_found', 'Không tìm thấy Project.');
    }
    if (!resolved.access.can_edit) {
      throw new AppError(
        403,
        'insufficient_org_role',
        'Bạn không có quyền chỉnh sửa Project.',
      );
    }

    const fields: Record<string, string> = {};
    let nextName = resolved.project.name;
    let nextDescription = resolved.project.description;
    let nextEntryPath = resolved.project.entry_file_path;

    if (input.name !== undefined) {
      const n = typeof input.name === 'string' ? input.name.trim() : '';
      if ([...n].length < 1 || [...n].length > 120) {
        fields.name = 'Tên Project phải từ 1 đến 120 ký tự.';
      } else {
        nextName = n;
      }
    }

    if (input.description !== undefined) {
      if (input.description === null) {
        nextDescription = null;
      } else if (typeof input.description === 'string') {
        const d = input.description.trim();
        if ([...d].length > 500) {
          fields.description = 'Mô tả tối đa 500 ký tự.';
        } else {
          nextDescription = d.length > 0 ? d : null;
        }
      } else {
        fields.description = 'Mô tả không hợp lệ.';
      }
    }

    if (input.entry_file_path !== undefined) {
      if (typeof input.entry_file_path !== 'string' || !input.entry_file_path) {
        throw new AppError(
          400,
          'entry_file_not_found',
          'Tệp mở đầu không tồn tại trong bản upload hiện hành.',
        );
      }
      if (!resolved.project.active_upload_id) {
        throw new AppError(
          400,
          'entry_file_not_found',
          'Project chưa có bản upload nào.',
        );
      }
      const fileRes = await this.pool.query(
        `SELECT 1 FROM project_files
         WHERE upload_id = $1 AND relative_path = $2 AND kind IN ('markdown', 'code')`,
        [resolved.project.active_upload_id, input.entry_file_path],
      );
      if (!fileRes.rowCount || fileRes.rowCount === 0) {
        throw new AppError(
          400,
          'entry_file_not_found',
          'Tệp mở đầu không tồn tại hoặc không phải tệp văn bản/mã nguồn hợp lệ.',
        );
      }
      nextEntryPath = input.entry_file_path;
    }

    if (Object.keys(fields).length > 0) {
      throw new AppError(400, 'invalid_input', 'Dữ liệu cập nhật không hợp lệ.', {
        fields,
      });
    }

    const upd = await this.pool.query<ProjectRow>(
      `UPDATE projects
       SET name = $1, description = $2, entry_file_path = $3, updated_at = now()
       WHERE id = $4
       RETURNING *`,
      [nextName, nextDescription, nextEntryPath, projectId],
    );
    const p = upd.rows[0];

    auditLog('proj.updated', {
      requestId,
      actorUserId,
      targetId: projectId,
    });

    return {
      project: {
        id: p.id,
        org_id: p.org_id,
        name: p.name,
        slug: p.slug,
        description: p.description,
        active_upload_id: p.active_upload_id,
        entry_file_path: p.entry_file_path,
        updated_at: p.updated_at.toISOString(),
      },
    };
  }

  /**
   * PROJ-R2 / PROJ-API2 (DELETE): Delete project + cascade DB rows + delete stored blobs.
   */
  async deleteProject(
    actorUserId: string,
    actorEmail: string,
    projectId: string,
    requestId?: string,
  ): Promise<void> {
    const resolved = await this.accessService.resolveProjectAccess(
      actorUserId,
      actorEmail,
      projectId,
    );
    if (resolved.access.source === 'direct_share') {
      throw new AppError(404, 'not_found', 'Không tìm thấy Project.');
    }
    if (!resolved.access.can_edit) {
      throw new AppError(
        403,
        'insufficient_org_role',
        'Bạn không có quyền xóa Project.',
      );
    }

    await this.pool.query('DELETE FROM projects WHERE id = $1', [projectId]);
    await this.storage.deletePrefix(`projects/${projectId}`);

    auditLog('proj.deleted', {
      requestId,
      actorUserId,
      targetId: projectId,
    });
  }

  /**
   * PROJ-R3..R6 / PROJ-API3: Validate folder upload, store blobs, and atomically swap active_upload_id.
   */
  async uploadFolder(
    actorUserId: string,
    actorEmail: string,
    projectId: string,
    rawFiles: Array<{ buffer: Buffer }>,
    manifest: string[],
    requestId?: string,
  ) {
    const resolved = await this.accessService.resolveProjectAccess(
      actorUserId,
      actorEmail,
      projectId,
    );
    if (resolved.access.source === 'direct_share') {
      throw new AppError(404, 'not_found', 'Không tìm thấy Project.');
    }
    if (!resolved.access.can_edit) {
      throw new AppError(
        403,
        'insufficient_org_role',
        'Bạn không có quyền upload tài liệu cho Project.',
      );
    }

    const batch = validateAndNormalizeUpload(rawFiles, manifest);
    const uploadId = crypto.randomUUID();
    const now = new Date();

    // Create uploading record
    await this.pool.query(
      `INSERT INTO project_uploads
         (id, project_id, uploaded_by, status, markdown_count, asset_count, total_bytes, created_at)
       VALUES ($1, $2, $3, 'uploading', $4, $5, $6, $7)`,
      [
        uploadId,
        projectId,
        actorUserId,
        batch.markdownCount,
        batch.assetCount,
        batch.totalBytes,
        now,
      ],
    );

    const uploadPrefix = `projects/${projectId}/uploads/${uploadId}`;

    try {
      // Write blobs to storage before the atomic DB swap transaction
      for (const f of batch.files) {
        const storageKey = `${uploadPrefix}/${f.sha256}`;
        await this.storage.put(storageKey, f.buffer);
      }

      const readablePaths = batch.files
        .filter((f) => f.kind === 'markdown' || f.kind === 'code')
        .map((f) => f.relativePath);
      const nextEntryPath = selectEntryFilePath(
        resolved.project.entry_file_path,
        readablePaths,
      );

      await withTransaction(this.pool, async (client) => {
        for (const f of batch.files) {
          const storageKey = `${uploadPrefix}/${f.sha256}`;
          await client.query(
            `INSERT INTO project_files
               (id, upload_id, project_id, relative_path, kind, mime_type, size_bytes, content_sha256, storage_key, searchable_text, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [
              crypto.randomUUID(),
              uploadId,
              projectId,
              f.relativePath,
              f.kind,
              f.mimeType,
              f.sizeBytes,
              f.sha256,
              storageKey,
              f.searchableText,
              now,
            ],
          );
        }

        // Mark previous ready uploads as superseded
        await client.query(
          `UPDATE project_uploads
           SET status = 'superseded'
           WHERE project_id = $1 AND id <> $2 AND status = 'ready'`,
          [projectId, uploadId],
        );

        // Mark new upload ready
        await client.query(
          `UPDATE project_uploads SET status = 'ready' WHERE id = $1`,
          [uploadId],
        );

        // Atomically swap active_upload_id and entry_file_path on project
        await client.query(
          `UPDATE projects
           SET active_upload_id = $1, entry_file_path = $2, updated_at = $3
           WHERE id = $4`,
          [uploadId, nextEntryPath, now, projectId],
        );
      });

      auditLog('proj.upload_completed', {
        requestId,
        actorUserId,
        targetId: uploadId,
        details: {
          project_id: projectId,
          markdown_count: batch.markdownCount,
          asset_count: batch.assetCount,
        },
      });

      return {
        upload: {
          id: uploadId,
          status: 'ready' as const,
          markdown_count: batch.markdownCount,
          asset_count: batch.assetCount,
          total_bytes: batch.totalBytes,
          ignored_count: batch.ignoredCount,
          created_at: now.toISOString(),
        },
        entry_file_path: nextEntryPath,
      };
    } catch (err) {
      // Mark failed and clean up any blobs written for this failed upload
      await this.pool
        .query(`UPDATE project_uploads SET status = 'failed' WHERE id = $1`, [
          uploadId,
        ])
        .catch(() => {});
      await this.storage.deletePrefix(uploadPrefix).catch(() => {});
      throw err;
    }
  }

  /**
   * PROJ-API4: Get current active upload metadata for a viewable project.
   */
  async getCurrentUpload(
    actorUserId: string,
    actorEmail: string,
    projectId: string,
  ) {
    const resolved = await this.accessService.resolveProjectAccess(
      actorUserId,
      actorEmail,
      projectId,
    );

    if (!resolved.project.active_upload_id) {
      return {
        project_id: resolved.project.id,
        entry_file_path: resolved.project.entry_file_path,
        active_upload: null,
      };
    }

    const upRes = await this.pool.query<ProjectUploadRow>(
      `SELECT * FROM project_uploads WHERE id = $1`,
      [resolved.project.active_upload_id],
    );
    const u = upRes.rows[0];

    return {
      project_id: resolved.project.id,
      entry_file_path: resolved.project.entry_file_path,
      active_upload: u
        ? {
            id: u.id,
            markdown_count: u.markdown_count,
            asset_count: u.asset_count,
            total_bytes: Number(u.total_bytes),
            created_at: u.created_at.toISOString(),
          }
        : null,
    };
  }
}
