import crypto from 'node:crypto';
import path from 'node:path';
import type { FileKind } from '../../db/schema/proj.js';
import { AppError } from '../../lib/errors.js';

export const MAX_UPLOAD_FILES = 500;
export const MAX_MARKDOWN_BYTES = 2 * 1024 * 1024; // 2 MiB
export const MAX_ASSET_BYTES = 5 * 1024 * 1024; // 5 MiB
export const MAX_TOTAL_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MiB

const IGNORED_FILENAMES = new Set(['.DS_Store', 'Thumbs.db']);
const IGNORED_SEGMENTS = new Set(['.git', 'node_modules']);

const ASSET_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

const CODE_MIME_BY_EXT: Record<string, string> = {
  '.py': 'text/x-python',
  '.figcraft': 'application/octet-stream',
};

export interface ValidatedUploadFile {
  relativePath: string;
  kind: FileKind;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  buffer: Buffer;
  searchableText: string | null;
}

export interface ValidatedUploadBatch {
  files: ValidatedUploadFile[];
  markdownCount: number;
  codeCount: number;
  assetCount: number;
  totalBytes: number;
  ignoredCount: number;
}

function matchesImageMagicBytes(ext: string, buf: Buffer): boolean {
  if (ext === '.png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return (
      buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
    );
  }
  if (ext === '.gif') {
    if (buf.length < 6) return false;
    const hdr = buf.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (ext === '.webp') {
    if (buf.length < 12) return false;
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

/**
 * PROJ-R3 & PROJ-R4: Normalize paths, strip common root folder, filter noise,
 * validate UTF-8 / magic bytes, and enforce count & size limits.
 */
export function validateAndNormalizeUpload(
  rawFiles: Array<{ buffer: Buffer }>,
  manifest: string[],
): ValidatedUploadBatch {
  if (
    !Array.isArray(manifest) ||
    rawFiles.length === 0 ||
    rawFiles.length !== manifest.length
  ) {
    throw new AppError(
      400,
      'invalid_file_path',
      'Danh sách tệp và manifest không khớp.',
    );
  }

  let ignoredCount = 0;
  const candidateEntries: Array<{ segments: string[]; buffer: Buffer }> = [];

  for (let i = 0; i < manifest.length; i++) {
    const rawPath = manifest[i];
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
        { path: rawPath },
      );
    }

    const posix = rawPath.replace(/\\/g, '/').normalize('NFC');
    if (posix.startsWith('/')) {
      throw new AppError(
        400,
        'invalid_file_path',
        'Đường dẫn tệp không được bắt đầu bằng /.',
        { path: rawPath },
      );
    }

    const segments = posix.split('/');
    if (segments.some((s) => s === '' || s === '.' || s === '..')) {
      throw new AppError(
        400,
        'invalid_file_path',
        'Đường dẫn tệp chứa phân đoạn không hợp lệ.',
        { path: rawPath },
      );
    }

    const filename = segments[segments.length - 1];
    if (
      IGNORED_FILENAMES.has(filename) ||
      segments.some((s) => IGNORED_SEGMENTS.has(s))
    ) {
      ignoredCount++;
      continue;
    }

    candidateEntries.push({ segments, buffer: rawFiles[i].buffer });
  }

  // Strip common root directory prefix if all kept files share the same top-level folder
  const stripRoot =
    candidateEntries.length > 0 &&
    candidateEntries.every((e) => e.segments.length >= 2) &&
    candidateEntries.every(
      (e) => e.segments[0] === candidateEntries[0].segments[0],
    );

  const seenPaths = new Set<string>();
  const validatedFiles: ValidatedUploadFile[] = [];
  let markdownCount = 0;
  let codeCount = 0;
  let assetCount = 0;
  let totalBytes = 0;

  if (candidateEntries.length > MAX_UPLOAD_FILES) {
    throw new AppError(
      413,
      'upload_limit_exceeded',
      `Số lượng tệp vượt quá giới hạn tối đa ${MAX_UPLOAD_FILES} tệp.`,
      { limit: 'max_files', max: MAX_UPLOAD_FILES, actual: candidateEntries.length },
    );
  }

  const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

  for (const entry of candidateEntries) {
    const finalSegments = stripRoot ? entry.segments.slice(1) : entry.segments;
    const relativePath = finalSegments.join('/');

    if (!relativePath || relativePath.length > 512) {
      throw new AppError(
        400,
        'invalid_file_path',
        'Đường dẫn tệp sau chuẩn hóa không hợp lệ.',
        { path: relativePath },
      );
    }

    if (seenPaths.has(relativePath)) {
      throw new AppError(
        400,
        'invalid_file_path',
        'Tồn tại đường dẫn tệp trùng lặp sau chuẩn hóa.',
        { path: relativePath },
      );
    }
    seenPaths.add(relativePath);

    const ext = path.posix.extname(relativePath).toLowerCase();
    const sizeBytes = entry.buffer.length;
    totalBytes += sizeBytes;

    if (totalBytes > MAX_TOTAL_UPLOAD_BYTES) {
      throw new AppError(
        413,
        'upload_limit_exceeded',
        'Tổng dung lượng đợt upload vượt quá 50 MiB.',
        { limit: 'max_total_bytes', max: MAX_TOTAL_UPLOAD_BYTES, actual: totalBytes },
      );
    }

    if (ext === '.md' || ext === '.markdown') {
      if (sizeBytes > MAX_MARKDOWN_BYTES) {
        throw new AppError(
          413,
          'upload_limit_exceeded',
          `Tệp Markdown "${relativePath}" vượt quá giới hạn 2 MiB.`,
          { limit: 'max_markdown_bytes', max: MAX_MARKDOWN_BYTES, path: relativePath },
        );
      }

      let searchableText: string;
      try {
        searchableText = utf8Decoder.decode(entry.buffer);
      } catch {
        throw new AppError(
          400,
          'invalid_utf8_markdown',
          `Tệp Markdown "${relativePath}" không phải văn bản UTF-8 hợp lệ.`,
          { path: relativePath },
        );
      }

      const sha256 = crypto
        .createHash('sha256')
        .update(entry.buffer)
        .digest('hex');

      markdownCount++;
      validatedFiles.push({
        relativePath,
        kind: 'markdown',
        mimeType: 'text/markdown',
        sizeBytes,
        sha256,
        buffer: entry.buffer,
        searchableText,
      });
    } else if (CODE_MIME_BY_EXT[ext]) {
      const maxBytes = ext === '.figcraft' ? MAX_ASSET_BYTES : MAX_MARKDOWN_BYTES;
      if (sizeBytes > maxBytes) {
        throw new AppError(
          413,
          'upload_limit_exceeded',
          `Tệp "${relativePath}" vượt quá giới hạn ${ext === '.figcraft' ? '5 MiB' : '2 MiB'}.`,
          { limit: ext === '.figcraft' ? 'max_asset_bytes' : 'max_markdown_bytes', max: maxBytes, path: relativePath },
        );
      }

      let searchableText: string | null = null;
      let mimeType = CODE_MIME_BY_EXT[ext];
      if (ext === '.py') {
        try {
          searchableText = utf8Decoder.decode(entry.buffer);
        } catch {
          throw new AppError(
            400,
            'invalid_utf8_markdown',
            `Tệp "${relativePath}" không phải văn bản UTF-8 hợp lệ.`,
            { path: relativePath },
          );
        }
      } else {
        // .figcraft may be either binary or UTF-8 JSON/text
        try {
          const decoded = utf8Decoder.decode(entry.buffer);
          if (!decoded.includes('\0')) {
            searchableText = decoded;
            mimeType = 'application/json';
          }
        } catch {
          searchableText = null;
        }
      }

      const sha256 = crypto
        .createHash('sha256')
        .update(entry.buffer)
        .digest('hex');

      codeCount++;
      validatedFiles.push({
        relativePath,
        kind: 'code',
        mimeType,
        sizeBytes,
        sha256,
        buffer: entry.buffer,
        searchableText,
      });
    } else if (ASSET_MIME_BY_EXT[ext]) {
      if (sizeBytes > MAX_ASSET_BYTES) {
        throw new AppError(
          413,
          'upload_limit_exceeded',
          `Tệp ảnh "${relativePath}" vượt quá giới hạn 5 MiB.`,
          { limit: 'max_asset_bytes', max: MAX_ASSET_BYTES, path: relativePath },
        );
      }

      if (!matchesImageMagicBytes(ext, entry.buffer)) {
        throw new AppError(
          400,
          'unsupported_file_type',
          `Nội dung ảnh "${relativePath}" không khớp định dạng ${ext}.`,
          { path: relativePath },
        );
      }

      const sha256 = crypto
        .createHash('sha256')
        .update(entry.buffer)
        .digest('hex');

      assetCount++;
      validatedFiles.push({
        relativePath,
        kind: 'asset',
        mimeType: ASSET_MIME_BY_EXT[ext],
        sizeBytes,
        sha256,
        buffer: entry.buffer,
        searchableText: null,
      });
    } else {
      throw new AppError(
        400,
        'unsupported_file_type',
        `Định dạng tệp "${relativePath}" không được hỗ trợ.`,
        { path: relativePath },
      );
    }
  }

  if (markdownCount + codeCount === 0) {
    throw new AppError(
      400,
      'no_markdown_files',
      'Thư mục upload phải chứa ít nhất 1 tệp tài liệu/mã nguồn (.md, .markdown, .py hoặc .figcraft).',
    );
  }

  return {
    files: validatedFiles,
    markdownCount,
    codeCount,
    assetCount,
    totalBytes,
    ignoredCount,
  };
}
