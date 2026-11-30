import crypto from 'node:crypto';
import type { Express } from 'express';
import type pg from 'pg';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createPool } from '../../src/db/pool.js';
import { extractSessionCookie } from '../auth/helpers.js';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres@localhost:5432/mdhub_test';

export function createOrgTestContext() {
  const pool = createPool(TEST_DB_URL);
  const { app } = createApp(pool, {
    nodeEnv: 'test',
    cookieSecure: false,
    appOrigin: 'http://localhost:5173',
  });

  return {
    pool,
    app,
    async setup() {
      await runMigrations(pool);
    },
    async reset() {
      await pool.query(
        'TRUNCATE TABLE project_shares, projects, org_members, orgs, sessions, users CASCADE',
      );
    },
    async teardown() {
      await pool.end();
    },
  };
}

export async function registerUser(
  app: Express,
  email: string,
  displayName: string,
): Promise<{ id: string; email: string; cookie: string }> {
  const res = await request(app).post('/api/v1/auth/register').send({
    email,
    display_name: displayName,
    password: 'password-1234',
  });
  if (res.status !== 201) {
    throw new Error(`Failed to register ${email}: ${res.status}`);
  }
  const { cookieHeader } = extractSessionCookie(res.headers['set-cookie']);
  return {
    id: res.body.user.id,
    email: res.body.user.email,
    cookie: cookieHeader,
  };
}

export async function insertProject(
  pool: pg.Pool,
  orgId: string,
  name: string,
  slug: string,
  createdBy: string,
): Promise<string> {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO projects (id, org_id, name, slug, created_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, orgId, name, slug, createdBy],
  );
  return id;
}
