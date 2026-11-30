-- 002_org.sql: ENT-ORG, ENT-ORG-MEMBER, ENT-PROJECT, ENT-PROJECT-SHARE (ORG-R1..ORG-R10)

CREATE TABLE IF NOT EXISTS orgs (
  id UUID PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  slug VARCHAR(63) NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS org_members (
  id UUID PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  user_id UUID NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_email VARCHAR(254) NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  status VARCHAR(16) NOT NULL CHECK (status IN ('active', 'pending')),
  invited_by UUID NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, invited_email)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_org_members_org_user
  ON org_members (org_id, user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_org_members_email_status
  ON org_members (invited_email, status);

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(63) NOT NULL,
  description VARCHAR(500) NULL,
  active_upload_id UUID NULL,
  entry_file_path VARCHAR(512) NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_projects_org_created
  ON projects (org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS project_shares (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  user_id UUID NULL REFERENCES users(id) ON DELETE CASCADE,
  shared_email VARCHAR(254) NOT NULL,
  permission VARCHAR(16) NOT NULL DEFAULT 'viewer' CHECK (permission IN ('viewer')),
  status VARCHAR(16) NOT NULL CHECK (status IN ('active', 'pending', 'revoked')),
  granted_by UUID NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_project_shares_active_pending
  ON project_shares (project_id, shared_email)
  WHERE status IN ('active', 'pending');

CREATE INDEX IF NOT EXISTS idx_project_shares_user_status
  ON project_shares (user_id, status);

CREATE INDEX IF NOT EXISTS idx_project_shares_email_status
  ON project_shares (shared_email, status);

CREATE INDEX IF NOT EXISTS idx_project_shares_org_status
  ON project_shares (org_id, status);
