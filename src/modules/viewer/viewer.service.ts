import type pg from 'pg';
import type { ProjectFileRow } from '../../db/schema/proj.js';
import { AppError } from '../../lib/errors.js';
import { extractZipEntry } from '../../lib/zip-extract.js';
import { isUuid, ProjectAccessService } from '../org/project-access.service.js';
import type { BlobStorage } from '../proj/blob-storage.js';

export function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_ -]/gu, '')
    .replace(/ /g, '-');
}

function validateQueryPath(rawPath: unknown): string {
  if (
    typeof rawPath !== 'string' ||
    rawPath.length === 0 ||
    rawPath.length > 512 ||
    rawPath.includes('\0')
  ) {
    throw new AppError(
      400,
      'invalid_file_path',
      'Đường dẫn tệp không hợp lệ.',
    );
  }
  const posix = rawPath.replace(/\\/g, '/').normalize('NFC');
  if (posix.startsWith('/')) {
    throw new AppError(
      400,
      'invalid_file_path',
      'Đường dẫn tệp không được bắt đầu bằng /.',
    );
  }
  const segs = posix.split('/');
  if (segs.some((s) => s === '' || s === '.' || s === '..')) {
    throw new AppError(
      400,
      'invalid_file_path',
      'Đường dẫn tệp chứa phân đoạn không hợp lệ.',
    );
  }
  return posix;
}

function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&');
}

function extractSearchMatch(
  relativePath: string,
  content: string,
  query: string,
) {
  const lines = content.split(/\r?\n/);
  const lowerQ = query.toLowerCase();

  let currentHeadingTitle = relativePath.split('/').pop() ?? relativePath;
  let currentHeadingSlug = '';
  let matchLineIdx = -1;
  let matchColIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const headingMatch = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (headingMatch) {
      currentHeadingTitle = headingMatch[2].trim();
      currentHeadingSlug = slugifyHeading(currentHeadingTitle);
    }

    const idx = line.toLowerCase().indexOf(lowerQ);
    if (idx !== -1 && matchLineIdx === -1) {
      matchLineIdx = i;
      matchColIdx = idx;
      break;
    }
  }

  if (matchLineIdx === -1) {
    // Matched by relative_path
    const firstHeading = lines.find((l) => /^#{1,6}\s+/.test(l));
    if (firstHeading) {
      const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(firstHeading);
      if (m) {
        currentHeadingTitle = m[1].trim();
        currentHeadingSlug = slugifyHeading(currentHeadingTitle);
      }
    }
    const preview = lines
      .filter((l) => l.trim().length > 0)
      .slice(0, 2)
      .join(' ')
      .slice(0, 140);
    return {
      path: relativePath,
      heading_title: currentHeadingTitle,
      heading_slug: currentHeadingSlug,
      line_number: 1,
      snippet: preview,
      highlight_ranges: [] as Array<[number, number]>,
    };
  }

  const matchedLine = lines[matchLineIdx];
  const windowRadius = 60;
  const start = Math.max(0, matchColIdx - windowRadius);
  const end = Math.min(
    matchedLine.length,
    matchColIdx + query.length + windowRadius,
  );
  const prefix = start > 0 ? '...' : '';
  const suffix = end < matchedLine.length ? '...' : '';
  const snippet = `${prefix}${matchedLine.slice(start, end)}${suffix}`;
  const hlStart = prefix.length + (matchColIdx - start);
  const hlEnd = hlStart + query.length;

  return {
    path: relativePath,
    heading_title: currentHeadingTitle,
    heading_slug: currentHeadingSlug,
    line_number: matchLineIdx + 1,
    snippet,
    highlight_ranges: [[hlStart, hlEnd]] as Array<[number, number]>,
  };
}

export class ViewerService {
  constructor(
    private readonly pool: pg.Pool,
    private readonly accessService: ProjectAccessService,
    private readonly storage: BlobStorage,
  ) {}

  /**
   * VIEWER-R1 / VIEWER-API1: Get project file tree for active_upload_id.
   */
  async getTree(userId: string, userEmail: string, projectId: string) {
    const resolved = await this.accessService.resolveProjectAccess(
      userId,
      userEmail,
      projectId,
    );

    let orgSlug: string | null = null;
    if (resolved.access.source === 'org_member') {
      const orgRes = await this.pool.query<{ slug: string }>(
        'SELECT slug FROM orgs WHERE id = $1',
        [resolved.project.org_id],
      );
      orgSlug = orgRes.rows[0]?.slug ?? null;
    }

    let files: Array<{ path: string; kind: string; size_bytes: number }> = [];
    if (resolved.project.active_upload_id) {
      const filesRes = await this.pool.query<{
        relative_path: string;
        kind: string;
        size_bytes: number;
      }>(
        `SELECT relative_path, kind, size_bytes
         FROM project_files
         WHERE upload_id = $1
         ORDER BY relative_path ASC`,
        [resolved.project.active_upload_id],
      );
      files = filesRes.rows.map((r) => ({
        path: r.relative_path,
        kind: r.kind,
        size_bytes: r.size_bytes,
      }));
    }

    return {
      project: {
        id: resolved.project.id,
        name: resolved.project.name,
        slug: resolved.project.slug,
        org_name: resolved.project.org_name,
        org_slug: orgSlug,
        can_edit: resolved.access.can_edit,
      },
      active_upload_id: resolved.project.active_upload_id,
      entry_file_path: resolved.project.entry_file_path,
      files,
    };
  }

  /**
   * VIEWER-R1 / VIEWER-R2 / VIEWER-API2: Read UTF-8 markdown blob with ETag support.
   * Always checks resolveProjectAccess BEFORE checking If-None-Match (ORG-R10).
   */
  async getMarkdownBlob(
    userId: string,
    userEmail: string,
    projectId: string,
    rawPath: unknown,
    uploadIdParam?: string,
    ifNoneMatch?: string,
  ) {
    const resolved = await this.accessService.resolveProjectAccess(
      userId,
      userEmail,
      projectId,
    );
    const relativePath = validateQueryPath(rawPath);

    const targetUploadId = uploadIdParam ?? resolved.project.active_upload_id;
    if (!targetUploadId || !isUuid(targetUploadId)) {
      throw new AppError(
        404,
        'file_not_found',
        'Không tìm thấy tệp trong Project.',
      );
    }

    const fileRes = await this.pool.query<ProjectFileRow>(
      `SELECT pf.*
       FROM project_files pf
       JOIN project_uploads pu ON pu.id = pf.upload_id
       WHERE pf.project_id = $1
         AND pf.upload_id = $2
         AND pf.relative_path = $3
         AND pf.kind IN ('markdown', 'code')
         AND pu.status IN ('ready', 'superseded')`,
      [projectId, targetUploadId, relativePath],
    );

    const file = fileRes.rows[0];
    if (!file) {
      throw new AppError(
        404,
        'file_not_found',
        'Không tìm thấy tệp trong bản chụp hiện hành.',
      );
    }

    const etag = `"${targetUploadId}:${file.content_sha256}"`;
    if (ifNoneMatch && ifNoneMatch === etag) {
      return { notModified: true as const, etag };
    }

    const buf = await this.storage.get(file.storage_key);
    let textContent = '';
    let isBinary = false;
    let contentBase64: string | undefined;

    try {
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(buf);
      if (decoded.includes('\0')) {
        isBinary = true;
      } else {
        textContent = decoded;
      }
    } catch {
      isBinary = true;
    }

    if (isBinary) {
      contentBase64 = buf.toString('base64');
    }

    let figcraftDocument: Record<string, unknown> | undefined;
    if (file.relative_path.toLowerCase().endsWith('.figcraft')) {
      try {
        if (isBinary) {
          const docEntry = extractZipEntry(buf, 'document.json');
          if (docEntry) {
            figcraftDocument = JSON.parse(docEntry.toString('utf8')) as Record<
              string,
              unknown
            >;
          }
        } else if (textContent.trim().startsWith('{')) {
          figcraftDocument = JSON.parse(textContent) as Record<string, unknown>;
        }
      } catch {
        figcraftDocument = undefined;
      }
    }

    return {
      notModified: false as const,
      etag,
      body: {
        upload_id: targetUploadId,
        path: file.relative_path,
        content: textContent,
        is_binary: isBinary,
        ...(contentBase64 ? { content_base64: contentBase64 } : {}),
        ...(figcraftDocument ? { figcraft_document: figcraftDocument } : {}),
        size_bytes: file.size_bytes,
        content_sha256: file.content_sha256,
      },
    };
  }

  /**
   * VIEWER-R1 / VIEWER-R2 / VIEWER-API3: Stream static image asset safely.
   */
  async getAsset(
    userId: string,
    userEmail: string,
    projectId: string,
    rawPath: unknown,
  ) {
    const resolved = await this.accessService.resolveProjectAccess(
      userId,
      userEmail,
      projectId,
    );
    const relativePath = validateQueryPath(rawPath);

    if (!resolved.project.active_upload_id) {
      throw new AppError(404, 'file_not_found', 'Project chưa có tài liệu.');
    }

    const fileRes = await this.pool.query<ProjectFileRow>(
      `SELECT * FROM project_files
       WHERE project_id = $1
         AND upload_id = $2
         AND relative_path = $3
         AND kind = 'asset'`,
      [projectId, resolved.project.active_upload_id, relativePath],
    );
    const file = fileRes.rows[0];
    if (!file) {
      throw new AppError(404, 'file_not_found', 'Không tìm thấy ảnh.');
    }

    const buffer = await this.storage.get(file.storage_key);
    return {
      buffer,
      mimeType: file.mime_type,
    };
  }

  /**
   * VIEWER-R7 / VIEWER-API4: Full-text search scoped to active_upload_id.
   */
  async searchMarkdown(
    userId: string,
    userEmail: string,
    projectId: string,
    rawQ: unknown,
    rawLimit: unknown,
  ) {
    const resolved = await this.accessService.resolveProjectAccess(
      userId,
      userEmail,
      projectId,
    );

    const q = typeof rawQ === 'string' ? rawQ.trim() : '';
    const qLen = [...q].length;
    if (qLen < 2 || qLen > 120) {
      throw new AppError(
        400,
        'invalid_input',
        'Từ khóa tìm kiếm phải từ 2 đến 120 ký tự.',
        { fields: { q: 'Từ khóa phải từ 2 đến 120 ký tự.' } },
      );
    }

    let limit = 20;
    if (rawLimit !== undefined && rawLimit !== '') {
      const parsed = Number(rawLimit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
        throw new AppError(
          400,
          'invalid_input',
          'Tham số limit phải từ 1 đến 50.',
          { fields: { limit: 'limit phải từ 1 đến 50.' } },
        );
      }
      limit = parsed;
    }

    const activeUploadId = resolved.project.active_upload_id;
    if (!activeUploadId) {
      return { upload_id: null, query: q, data: [] };
    }

    const pattern = `%${escapeLike(q)}%`;
    const res = await this.pool.query<{
      relative_path: string;
      searchable_text: string | null;
    }>(
      `SELECT relative_path, searchable_text
       FROM project_files
       WHERE project_id = $1
         AND upload_id = $2
         AND kind IN ('markdown', 'code')
         AND (relative_path ILIKE $3 ESCAPE '\\' OR searchable_text ILIKE $3 ESCAPE '\\')
       ORDER BY (relative_path ILIKE $3 ESCAPE '\\') DESC, relative_path ASC
       LIMIT $4`,
      [projectId, activeUploadId, pattern, limit],
    );

    const data = res.rows.map((row) =>
      extractSearchMatch(row.relative_path, row.searchable_text ?? '', q),
    );

    return {
      upload_id: activeUploadId,
      query: q,
      data,
    };
  }
}
