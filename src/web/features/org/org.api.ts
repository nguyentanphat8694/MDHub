import { ApiClientError, type ApiErrorBody } from '../auth/auth.api';

export type OrgRole = 'owner' | 'admin' | 'member';

export interface WorkspaceOrg {
  id: string;
  name: string;
  slug: string;
  my_role: OrgRole;
  project_count: number;
}

export interface SharedProjectSummary {
  id: string;
  name: string;
  slug: string;
  org_name: string;
  permission: 'viewer';
  shared_at: string;
}

export interface WorkspacesResponse {
  organizations: WorkspaceOrg[];
  shared_projects: SharedProjectSummary[];
}

export interface OrgProjectSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  updated_at: string;
}

export interface OrgDetailsResponse {
  organization: {
    id: string;
    name: string;
    slug: string;
    my_role: OrgRole;
  };
  projects: OrgProjectSummary[];
}

export interface OrgMemberItem {
  id: string;
  user_id: string | null;
  email: string;
  display_name: string | null;
  role: OrgRole;
  status: 'active' | 'pending';
  expires_at: string | null;
  created_at: string;
}

export interface ProjectShareItem {
  id: string;
  project_id: string;
  project_name: string;
  shared_email: string;
  status: 'active' | 'pending';
  granted_at: string;
  expires_at: string | null;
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

export const orgApi = {
  getWorkspaces(): Promise<WorkspacesResponse> {
    return requestJson('/api/v1/workspaces');
  },

  createOrg(input: {
    name: string;
    slug?: string;
  }): Promise<{ organization: WorkspaceOrg & { created_at: string } }> {
    return requestJson('/api/v1/orgs', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getOrgDetails(orgIdOrSlug: string): Promise<OrgDetailsResponse> {
    return requestJson(`/api/v1/orgs/${encodeURIComponent(orgIdOrSlug)}`);
  },

  listMembers(orgId: string): Promise<{ data: OrgMemberItem[] }> {
    return requestJson(`/api/v1/orgs/${orgId}/members`);
  },

  addMembers(
    orgId: string,
    input: { emails: string[]; role: OrgRole },
  ): Promise<{
    added: Array<{ id: string; email: string; role: OrgRole; status: string }>;
  }> {
    return requestJson(`/api/v1/orgs/${orgId}/members`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateMemberRole(
    orgId: string,
    memberId: string,
    role: OrgRole,
  ): Promise<{ member: { id: string; role: OrgRole; status: string } }> {
    return requestJson(`/api/v1/orgs/${orgId}/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },

  removeMember(orgId: string, memberId: string): Promise<void> {
    return requestJson(`/api/v1/orgs/${orgId}/members/${memberId}`, {
      method: 'DELETE',
    });
  },

  listProjectShares(
    orgId: string,
    projectId?: string,
  ): Promise<{ data: ProjectShareItem[] }> {
    const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
    return requestJson(`/api/v1/orgs/${orgId}/project-shares${qs}`);
  },

  shareProjects(
    orgId: string,
    input: { project_ids: string[]; emails: string[] },
  ): Promise<{
    shares: Array<{
      id: string;
      project_id: string;
      shared_email: string;
      permission: 'viewer';
      status: string;
      expires_at: string | null;
    }>;
  }> {
    return requestJson(`/api/v1/orgs/${orgId}/project-shares`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  revokeShare(orgId: string, shareId: string): Promise<void> {
    return requestJson(`/api/v1/orgs/${orgId}/project-shares/${shareId}`, {
      method: 'DELETE',
    });
  },

  getProjectAccess(projectId: string) {
    return requestJson(`/api/v1/projects/${projectId}/access`);
  },
};
