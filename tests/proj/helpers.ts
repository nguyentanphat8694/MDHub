import fs from 'node:fs/promises';
import path from 'node:path';
import { createApp } from '../../src/app.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createPool } from '../../src/db/pool.js';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres@localhost:5432/mdhub_test';

export function createProjTestContext(suiteName: string) {
  const storageDir = path.resolve(`./var/test-uploads-${suiteName}`);
  const pool = createPool(TEST_DB_URL);
  const { app, storage } = createApp(pool, {
    nodeEnv: 'test',
    cookieSecure: false,
    appOrigin: 'http://localhost:5173',
    storageLocalDir: storageDir,
  });

  return {
    pool,
    app,
    storage,
    storageDir,
    async setup() {
      await runMigrations(pool);
    },
    async reset() {
      await pool.query(
        'TRUNCATE TABLE project_files, project_uploads, project_shares, projects, org_members, orgs, sessions, users CASCADE',
      );
      await fs.rm(storageDir, { recursive: true, force: true });
    },
    async teardown() {
      await fs.rm(storageDir, { recursive: true, force: true });
      await pool.end();
    },
  };
}

export function validPngBuffer(): Buffer {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52,
  ]);
}
