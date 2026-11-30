export interface PublicUser {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
}

export interface MeResponse {
  user: PublicUser;
  session: {
    id: string;
    expires_at: string;
  };
}

export interface ApiErrorBody {
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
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

  if (res.status === 204) {
    return undefined as T;
  }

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

export function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/workspaces';
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/\\')) {
    return raw;
  }
  return '/workspaces';
}

export const authApi = {
  register(input: {
    email: string;
    display_name: string;
    password: string;
  }): Promise<{ user: PublicUser }> {
    return requestJson('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  login(input: {
    email: string;
    password: string;
  }): Promise<{ user: PublicUser }> {
    return requestJson('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getMe(): Promise<MeResponse> {
    return requestJson('/api/v1/auth/me', {
      method: 'GET',
    });
  },

  logout(): Promise<void> {
    return requestJson('/api/v1/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  changePassword(input: {
    current_password: string;
    new_password: string;
  }): Promise<{ revoked_other_sessions: number }> {
    return requestJson('/api/v1/auth/password', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
};
