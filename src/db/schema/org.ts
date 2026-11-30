export type OrgRole = 'owner' | 'admin' | 'member';
export type OrgMemberStatus = 'active' | 'pending';
export type ProjectShareStatus = 'active' | 'pending' | 'revoked';
export type EffectiveProjectRole = OrgRole | 'viewer';

export interface OrgRow {
  id: string;
  name: string;
  slug: string;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}

export interface OrgMemberRow {
  id: string;
  org_id: string;
  user_id: string | null;
  invited_email: string;
  role: OrgRole;
  status: OrgMemberStatus;
  invited_by: string;
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface ProjectRow {
  id: string;
  org_id: string;
  name: string;
  slug: string;
  description: string | null;
  active_upload_id: string | null;
  entry_file_path: string | null;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}

export interface ProjectShareRow {
  id: string;
  project_id: string;
  org_id: string;
  user_id: string | null;
  shared_email: string;
  permission: 'viewer';
  status: ProjectShareStatus;
  granted_by: string;
  expires_at: Date | null;
  revoked_at: Date | null;
  created_at: Date;
  updated_at: Date;
}
