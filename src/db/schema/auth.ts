export type UserStatus = 'active' | 'disabled';

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  status: UserStatus;
  failed_login_count: number;
  locked_until: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent: string | null;
  ip_address: string | null;
  expires_at: Date;
  revoked_at: Date | null;
  created_at: Date;
  last_seen_at: Date;
}

export interface PublicUser {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
}

export function toPublicUser(row: Pick<UserRow, 'id' | 'email' | 'display_name' | 'created_at'>): PublicUser {
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    created_at: row.created_at.toISOString(),
  };
}
