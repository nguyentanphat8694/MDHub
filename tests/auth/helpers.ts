import type pg from 'pg';
import { createApp } from '../../src/app.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createPool } from '../../src/db/pool.js';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres@localhost:5432/mdhub_test';

export function createTestContext() {
  const pool = createPool(TEST_DB_URL);
  const { app, authService } = createApp(pool, {
    nodeEnv: 'test',
    cookieSecure: false,
    appOrigin: 'http://localhost:5173',
  });

  return {
    pool,
    app,
    authService,
    async setup() {
      await runMigrations(pool);
    },
    async reset() {
      await pool.query('TRUNCATE TABLE sessions, users CASCADE');
    },
    async teardown() {
      await pool.end();
    },
  };
}

export function extractSessionCookie(setCookieHeader: string[] | string | undefined): {
  cookieHeader: string;
  rawToken: string;
  rawHeader: string;
} {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const match = headers.find((h) => h.startsWith('mdhub_sid='));
  if (!match) {
    throw new Error('Expected mdhub_sid Set-Cookie header');
  }
  const valuePart = match.split(';')[0];
  const rawToken = valuePart.slice('mdhub_sid='.length);
  return {
    cookieHeader: valuePart,
    rawToken,
    rawHeader: match,
  };
}

export async function getUserRow(pool: pg.Pool, email: string) {
  const res = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  return res.rows[0];
}
