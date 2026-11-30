import crypto from 'node:crypto';
import type pg from 'pg';
import { withTransaction } from '../../db/pool.js';
import {
  toPublicUser,
  type PublicUser,
  type UserRow,
} from '../../db/schema/auth.js';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyDummyPassword,
  verifyPassword,
} from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import { auditLog } from '../../lib/logger.js';

export const SESSION_COOKIE_NAME = 'mdhub_sid';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const SESSION_SLIDING_THRESHOLD_MS = 29 * 24 * 60 * 60 * 1000; // 29 days
export const SESSION_MAX_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
export const LOCKOUT_THRESHOLD = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

// Basic RFC 5322 email format check
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface RequestMeta {
  requestId?: string;
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface AuthResult {
  user: PublicUser;
  rawToken: string;
  expiresAt: Date;
}

export interface AuthenticatedSession {
  user: PublicUser;
  session: {
    id: string;
    expires_at: string;
  };
  renewed: boolean;
  expiresAt: Date;
}

function charLength(str: string): number {
  return [...str].length;
}

function sanitizeUserAgent(ua?: string | null): string | null {
  if (!ua) return null;
  return ua.slice(0, 512);
}

function sanitizeIp(ip?: string | null): string | null {
  if (!ip) return null;
  return ip.slice(0, 45);
}

export class AuthService {
  constructor(private readonly pool: pg.Pool) {}

  /**
   * AUTH-R1: Register a new user and create their first session atomically.
   */
  async register(
    input: { email?: unknown; display_name?: unknown; password?: unknown },
    meta: RequestMeta = {},
  ): Promise<AuthResult> {
    const fields: Record<string, string> = {};

    const rawEmail = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    if (!rawEmail || rawEmail.length > 254 || !EMAIL_REGEX.test(rawEmail)) {
      fields.email = 'Email không hợp lệ hoặc vượt quá 254 ký tự.';
    }

    const displayName =
      typeof input.display_name === 'string' ? input.display_name.trim() : '';
    const displayLen = charLength(displayName);
    if (displayLen < 1 || displayLen > 100) {
      fields.display_name = 'Tên hiển thị phải từ 1 đến 100 ký tự.';
    }

    const password = typeof input.password === 'string' ? input.password : '';
    const passwordLen = charLength(password);
    if (passwordLen < 8 || passwordLen > 72) {
      fields.password = 'Mật khẩu phải từ 8 đến 72 ký tự.';
    }

    if (Object.keys(fields).length > 0) {
      throw new AppError(400, 'invalid_input', 'Dữ liệu đăng ký không hợp lệ.', {
        fields,
      });
    }

    const passwordHash = await hashPassword(password);
    const userId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    try {
      const user = await withTransaction(this.pool, async (client) => {
        const userRes = await client.query<UserRow>(
          `INSERT INTO users (id, email, password_hash, display_name, status, failed_login_count, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'active', 0, $5, $5)
           RETURNING *`,
          [userId, rawEmail, passwordHash, displayName, now],
        );

        await client.query(
          `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, created_at, last_seen_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
          [
            sessionId,
            userId,
            tokenHash,
            sanitizeUserAgent(meta.userAgent),
            sanitizeIp(meta.ipAddress),
            expiresAt,
            now,
          ],
        );

        return userRes.rows[0];
      });

      auditLog('auth.register', {
        requestId: meta.requestId,
        actorUserId: user.id,
        targetId: user.id,
      });

      return {
        user: toPublicUser(user),
        rawToken,
        expiresAt,
      };
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') {
        throw new AppError(
          409,
          'email_already_exists',
          'Email này đã được đăng ký.',
          { field: 'email' },
        );
      }
      throw err;
    }
  }

  /**
   * AUTH-R2 & AUTH-R3: Authenticate by email/password with constant-time dummy check and 5-failure lockout.
   */
  async login(
    input: { email?: unknown; password?: unknown },
    meta: RequestMeta = {},
    now: Date = new Date(),
  ): Promise<AuthResult> {
    const fields: Record<string, string> = {};
    const rawEmail = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    const password = typeof input.password === 'string' ? input.password : '';

    if (!rawEmail) fields.email = 'Vui lòng nhập email.';
    if (!password) fields.password = 'Vui lòng nhập mật khẩu.';
    if (Object.keys(fields).length > 0) {
      throw new AppError(400, 'invalid_input', 'Thiếu thông tin đăng nhập.', {
        fields,
      });
    }

    const userRes = await this.pool.query<UserRow>(
      'SELECT * FROM users WHERE email = $1',
      [rawEmail],
    );
    const user = userRes.rows[0];

    if (!user) {
      await verifyDummyPassword(password);
      auditLog('auth.login_failed', {
        requestId: meta.requestId,
        details: { reason: 'unknown_email' },
      });
      throw new AppError(
        401,
        'invalid_credentials',
        'Email hoặc mật khẩu không đúng.',
      );
    }

    if (user.locked_until && user.locked_until.getTime() > now.getTime()) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((user.locked_until.getTime() - now.getTime()) / 1000),
      );
      throw new AppError(
        429,
        'account_locked',
        'Tài khoản tạm thời bị khóa do nhập sai mật khẩu nhiều lần.',
        { retry_after_seconds: retryAfterSeconds },
      );
    }

    const passwordOk = await verifyPassword(user.password_hash, password);
    if (!passwordOk) {
      const wasPreviouslyLocked =
        user.locked_until !== null && user.locked_until.getTime() <= now.getTime();
      const nextCount = wasPreviouslyLocked ? 1 : user.failed_login_count + 1;
      const nextLockedUntil =
        nextCount >= LOCKOUT_THRESHOLD
          ? new Date(now.getTime() + LOCKOUT_DURATION_MS)
          : null;

      await this.pool.query(
        `UPDATE users
         SET failed_login_count = $1, locked_until = $2, updated_at = $3
         WHERE id = $4`,
        [nextCount, nextLockedUntil, now, user.id],
      );

      auditLog(nextLockedUntil ? 'auth.account_locked' : 'auth.login_failed', {
        requestId: meta.requestId,
        actorUserId: user.id,
        targetId: user.id,
        details: { failed_login_count: nextCount },
      });

      throw new AppError(
        401,
        'invalid_credentials',
        'Email hoặc mật khẩu không đúng.',
      );
    }

    if (user.status === 'disabled') {
      throw new AppError(
        403,
        'account_disabled',
        'Tài khoản đã bị vô hiệu hóa.',
      );
    }

    const sessionId = crypto.randomUUID();
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    await withTransaction(this.pool, async (client) => {
      await client.query(
        `UPDATE users
         SET failed_login_count = 0, locked_until = NULL, updated_at = $1
         WHERE id = $2`,
        [now, user.id],
      );

      await client.query(
        `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, created_at, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
        [
          sessionId,
          user.id,
          tokenHash,
          sanitizeUserAgent(meta.userAgent),
          sanitizeIp(meta.ipAddress),
          expiresAt,
          now,
        ],
      );
    });

    auditLog('auth.login_success', {
      requestId: meta.requestId,
      actorUserId: user.id,
      targetId: sessionId,
    });

    return {
      user: toPublicUser(user),
      rawToken,
      expiresAt,
    };
  }

  /**
   * AUTH-R4: Validate session token and perform sliding expiration renewal (< 29d remaining -> +30d, capped at created_at + 90d).
   */
  async authenticateSession(
    rawToken: string,
    now: Date = new Date(),
  ): Promise<AuthenticatedSession | null> {
    if (!rawToken) return null;
    const tokenHash = hashSessionToken(rawToken);

    const res = await this.pool.query<{
      session_id: string;
      session_expires_at: Date;
      session_revoked_at: Date | null;
      session_created_at: Date;
      user_id: string;
      email: string;
      display_name: string;
      user_status: string;
      user_created_at: Date;
    }>(
      `SELECT
         s.id AS session_id,
         s.expires_at AS session_expires_at,
         s.revoked_at AS session_revoked_at,
         s.created_at AS session_created_at,
         u.id AS user_id,
         u.email,
         u.display_name,
         u.status AS user_status,
         u.created_at AS user_created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1`,
      [tokenHash],
    );

    const row = res.rows[0];
    if (!row) return null;
    if (row.session_revoked_at !== null) return null;
    if (row.session_expires_at.getTime() <= now.getTime()) return null;
    if (row.user_status !== 'active') return null;

    let expiresAt = row.session_expires_at;
    let renewed = false;

    const remainingMs = row.session_expires_at.getTime() - now.getTime();
    if (remainingMs < SESSION_SLIDING_THRESHOLD_MS) {
      const candidate = now.getTime() + SESSION_TTL_MS;
      const maxCap = row.session_created_at.getTime() + SESSION_MAX_LIFETIME_MS;
      const nextExpiresAt = new Date(Math.min(candidate, maxCap));

      await this.pool.query(
        `UPDATE sessions SET last_seen_at = $1, expires_at = $2 WHERE id = $3`,
        [now, nextExpiresAt, row.session_id],
      );
      expiresAt = nextExpiresAt;
      renewed = true;
    }

    return {
      user: {
        id: row.user_id,
        email: row.email,
        display_name: row.display_name,
        created_at: row.user_created_at.toISOString(),
      },
      session: {
        id: row.session_id,
        expires_at: expiresAt.toISOString(),
      },
      renewed,
      expiresAt,
    };
  }

  /**
   * AUTH-R5: Idempotently revoke the session matching rawToken.
   */
  async logout(rawToken?: string, meta: RequestMeta = {}): Promise<void> {
    if (!rawToken) return;
    const tokenHash = hashSessionToken(rawToken);
    const res = await this.pool.query<{ id: string; user_id: string }>(
      `UPDATE sessions
       SET revoked_at = now()
       WHERE token_hash = $1 AND revoked_at IS NULL
       RETURNING id, user_id`,
      [tokenHash],
    );

    if (res.rows[0]) {
      auditLog('auth.logout', {
        requestId: meta.requestId,
        actorUserId: res.rows[0].user_id,
        targetId: res.rows[0].id,
      });
    }
  }

  /**
   * AUTH-R6: Verify current_password, update password_hash, reset lockout, and revoke all other sessions atomically.
   */
  async changePassword(
    userId: string,
    currentSessionId: string,
    input: { current_password?: unknown; new_password?: unknown },
    meta: RequestMeta = {},
  ): Promise<{ revoked_other_sessions: number }> {
    const fields: Record<string, string> = {};
    const currentPassword =
      typeof input.current_password === 'string' ? input.current_password : '';
    const newPassword =
      typeof input.new_password === 'string' ? input.new_password : '';

    if (!currentPassword) {
      fields.current_password = 'Vui lòng nhập mật khẩu hiện tại.';
    }
    const newLen = charLength(newPassword);
    if (newLen < 8 || newLen > 72) {
      fields.new_password = 'Mật khẩu mới phải từ 8 đến 72 ký tự.';
    } else if (newPassword === currentPassword) {
      fields.new_password = 'Mật khẩu mới phải khác mật khẩu hiện tại.';
    }

    if (Object.keys(fields).length > 0) {
      throw new AppError(400, 'invalid_input', 'Dữ liệu đổi mật khẩu không hợp lệ.', {
        fields,
      });
    }

    const userRes = await this.pool.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [userId],
    );
    const user = userRes.rows[0];
    if (!user) {
      throw new AppError(401, 'unauthenticated', 'Phiên đăng nhập không hợp lệ.');
    }

    const valid = await verifyPassword(user.password_hash, currentPassword);
    if (!valid) {
      throw new AppError(
        401,
        'invalid_current_password',
        'Mật khẩu hiện tại không chính xác.',
      );
    }

    const newHash = await hashPassword(newPassword);
    const revokedOtherSessions = await withTransaction(
      this.pool,
      async (client) => {
        await client.query(
          `UPDATE users
           SET password_hash = $1, failed_login_count = 0, locked_until = NULL, updated_at = now()
           WHERE id = $2`,
          [newHash, userId],
        );

        const revokeRes = await client.query(
          `UPDATE sessions
           SET revoked_at = now()
           WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
          [userId, currentSessionId],
        );

        return revokeRes.rowCount ?? 0;
      },
    );

    auditLog('auth.password_changed', {
      requestId: meta.requestId,
      actorUserId: userId,
      targetId: userId,
      details: { revoked_other_sessions: revokedOtherSessions },
    });

    return { revoked_other_sessions: revokedOtherSessions };
  }
}
