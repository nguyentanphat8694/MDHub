import { ApiClientError, type ApiErrorBody } from '../auth/auth.api';

export interface ProjectDetail {
  id: string;
  org_id: string;
  name: string;
  slug: string;
  description: string | null;
  active_upload_id: string | null;
  entry_file_path: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CurrentUploadResponse {
  project_id: string;
  entry_file_path: string | null;
  active_upload: {
    id: string;
    markdown_count: number;
    asset_count: number;
    total_bytes: number;
    created_at: string;
  } | null;
}

export interface UploadResultResponse {
  upload: {
    id: string;
    status: 'ready';
    markdown_count: number;
    asset_count: number;
    total_bytes: number;
    ignored_count: number;
    created_at: string;
  };
  entry_file_path: string | null;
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

  if (res.status === 204) return undefined as T;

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

export const projApi = {
  createProject(
    orgId: string,
    input: { name: string; slug?: string; description?: string },
  ): Promise<{ project: ProjectDetail }> {
    return requestJson(`/api/v1/orgs/${orgId}/projects`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateProject(
    projectId: string,
    input: {
      name?: string;
      description?: string | null;
      entry_file_path?: string;
    },
  ): Promise<{ project: ProjectDetail }> {
    return requestJson(`/api/v1/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  deleteProject(projectId: string): Promise<void> {
    return requestJson(`/api/v1/projects/${projectId}`, {
      method: 'DELETE',
    });
  },

  getCurrentUpload(projectId: string): Promise<CurrentUploadResponse> {
    return requestJson(`/api/v1/projects/${projectId}/uploads/current`);
  },

  uploadFolder(
    projectId: string,
    files: File[],
    manifest: string[],
    onProgress?: (percent: number) => void,
  ): Promise<UploadResultResponse> {
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      for (const f of files) {
        formData.append('files', f);
      }
      formData.append('manifest', JSON.stringify(manifest));

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/v1/projects/${projectId}/uploads`);
      xhr.withCredentials = true;

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };

      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          body = null;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(body as UploadResultResponse);
        } else {
          const errBody = body as ApiErrorBody | null;
          reject(
            new ApiClientError(
              xhr.status,
              errBody?.error?.code ?? 'upload_error',
              errBody?.error?.message ?? 'Upload thất bại.',
              errBody?.error?.details,
            ),
          );
        }
      };

      xhr.onerror = () => {
        reject(
          new ApiClientError(
            0,
            'network_error',
            'Mất kết nối mạng trong quá trình upload.',
          ),
        );
      };

      xhr.send(formData);
    });
  },
};
