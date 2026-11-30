import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerUser } from '../org/helpers.js';
import { createProjTestContext } from './helpers.js';

const ctx = createProjTestContext('security');

beforeAll(async () => {
  await ctx.setup();
});

beforeEach(async () => {
  await ctx.reset();
});

afterAll(async () => {
  await ctx.teardown();
});

describe('PROJ-R3: Upload path & content security validation', () => {
  it('test_PROJ_AC3_rejects_traversal_invalid_utf8_and_bad_ext', async () => {
    const alice = await registerUser(ctx.app, 'alice@acme.com', 'Alice');
    const orgRes = await request(ctx.app)
      .post('/api/v1/orgs')
      .set('Cookie', alice.cookie)
      .send({ name: 'Acme Docs', slug: 'acme-docs' });
    const orgId = orgRes.body.organization.id;

    const projRes = await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/projects`)
      .set('Cookie', alice.cookie)
      .send({ name: 'System Guide', slug: 'system-guide' });
    const projectId = projRes.body.project.id;

    // 1. Path traversal ../secret.md -> 400 invalid_file_path
    const travRes = await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field('manifest', JSON.stringify(['../secret.md']))
      .attach('files', Buffer.from('# secret'), 'secret.md');
    expect(travRes.status).toBe(400);
    expect(travRes.body.error.code).toBe('invalid_file_path');

    // 2. Non-UTF-8 binary masquerading as .md -> 400 invalid_utf8_markdown
    const badUtf8 = await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field('manifest', JSON.stringify(['docs/bad.md']))
      .attach('files', Buffer.from([0xff, 0xfe, 0x00, 0x80]), 'bad.md');
    expect(badUtf8.status).toBe(400);
    expect(badUtf8.body.error.code).toBe('invalid_utf8_markdown');

    // 3. Unsupported .exe file -> 400 unsupported_file_type
    const badExt = await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field('manifest', JSON.stringify(['docs/malware.exe']))
      .attach('files', Buffer.from('MZ'), 'malware.exe');
    expect(badExt.status).toBe(400);
    expect(badExt.body.error.code).toBe('unsupported_file_type');

    // Verify no ready upload was created
    const uploads = await ctx.pool.query(
      "SELECT * FROM project_uploads WHERE project_id = $1 AND status = 'ready'",
      [projectId],
    );
    expect(uploads.rowCount).toBe(0);
  });
});
