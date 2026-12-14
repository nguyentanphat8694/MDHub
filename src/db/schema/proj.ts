export type UploadStatus = 'uploading' | 'ready' | 'failed' | 'superseded';
export type FileKind = 'markdown' | 'code' | 'asset';

export interface ProjectUploadRow {
  id: string;
  project_id: string;
  uploaded_by: string;
  status: UploadStatus;
  markdown_count: number;
  asset_count: number;
  total_bytes: string | number;
  created_at: Date;
}

export interface ProjectFileRow {
  id: string;
  upload_id: string;
  project_id: string;
  relative_path: string;
  kind: FileKind;
  mime_type: string;
  size_bytes: number;
  content_sha256: string;
  storage_key: string;
  searchable_text: string | null;
  created_at: Date;
}
