import { ApiClientError, type ApiErrorBody } from '../auth/auth.api';
import type { FigcraftDocument } from './FigcraftViewer';

export interface TreeFileItem {
  path: string;
  kind: 'markdown' | 'code' | 'asset';
  size_bytes: number;
}

export interface ProjectTreeResponse {
  project: {
    id: string;
    name: string;
    slug: string;
    org_name: string;
    org_slug: string | null;
    can_edit: boolean;
  };
  active_upload_id: string | null;
  entry_file_path: string | null;
  files: TreeFileItem[];
}

export interface MarkdownBlobResponse {
  upload_id: string;
  path: string;
  content: string;
  is_binary?: boolean;
  content_base64?: string;
  figcraft_document?: FigcraftDocument;
  size_bytes: number;
  content_sha256: string;
}

export interface SearchHit {
  path: string;
  heading_title: string;
  heading_slug: string;
  line_number: number;
  snippet: string;
  highlight_ranges: Array<[number, number]>;
}

export interface SearchResponse {
  upload_id: string | null;
  query: string;
  data: SearchHit[];
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    const errBody = body as ApiErrorBody | null;
    throw new ApiClientError(
      res.status,
      errBody?.error?.code ?? 'network_error',
      errBody?.error?.message ?? 'Không thể kết nối tới máy chủ.',
      errBody?.error?.details,
    );
  }
  return body as T;
}

export const viewerApi = {
  getTree(projectId: string): Promise<ProjectTreeResponse> {
    return requestJson(`/api/v1/projects/${projectId}/tree`);
  },

  getBlob(
    projectId: string,
    filePath: string,
    uploadId?: string,
  ): Promise<MarkdownBlobResponse> {
    const params = new URLSearchParams({ path: filePath });
    if (uploadId) params.set('upload_id', uploadId);
    return requestJson(
      `/api/v1/projects/${projectId}/blob?${params.toString()}`,
    );
  },

  search(
    projectId: string,
    query: string,
    limit = 20,
  ): Promise<SearchResponse> {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
    });
    return requestJson(
      `/api/v1/projects/${projectId}/search?${params.toString()}`,
    );
  },
};
