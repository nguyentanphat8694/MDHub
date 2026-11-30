-- 003_proj.sql: ENT-PROJECT-UPLOAD, ENT-PROJECT-FILE + pg_trgm (PROJ-R1..PROJ-R6, VIEWER-R7)

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS project_uploads (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  status VARCHAR(16) NOT NULL CHECK (status IN ('uploading', 'ready', 'failed', 'superseded')),
  markdown_count INTEGER NOT NULL DEFAULT 0,
  asset_count INTEGER NOT NULL DEFAULT 0,
  total_bytes BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_uploads_project_created
  ON project_uploads (project_id, created_at DESC);

ALTER TABLE projects
  DROP CONSTRAINT IF EXISTS fk_projects_active_upload;

ALTER TABLE projects
  ADD CONSTRAINT fk_projects_active_upload
  FOREIGN KEY (active_upload_id) REFERENCES project_uploads(id)
  ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS project_files (
  id UUID PRIMARY KEY,
  upload_id UUID NOT NULL REFERENCES project_uploads(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  relative_path VARCHAR(512) NOT NULL,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('markdown', 'asset')),
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_sha256 CHAR(64) NOT NULL,
  storage_key VARCHAR(512) NOT NULL,
  searchable_text TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (upload_id, relative_path)
);

CREATE INDEX IF NOT EXISTS idx_project_files_proj_upload_kind
  ON project_files (project_id, upload_id, kind);

CREATE INDEX IF NOT EXISTS idx_project_files_searchable_trgm
  ON project_files USING gin (searchable_text gin_trgm_ops);
