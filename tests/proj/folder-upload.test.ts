import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerUser } from '../org/helpers.js';
import { createProjTestContext, validPngBuffer } from './helpers.js';

const ctx = createProjTestContext('folder-upload');

beforeAll(async () => {
  await ctx.setup();
});

beforeEach(async () => {
  await ctx.reset();
});

afterAll(async () => {
  await ctx.teardown();
});

describe('PROJ-R3 / PROJ-R6: Folder upload normalization & entry file', () => {
  it('test_PROJ_AC2_strips_root_ignores_noise_and_picks_readme', async () => {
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

    const manifest = [
      'docs-v1/README.md',
      'docs-v1/arch/flow.md',
      'docs-v1/arch/img.png',
      'docs-v1/.DS_Store',
    ];

    const upRes = await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field('manifest', JSON.stringify(manifest))
      .attach('files', Buffer.from('# Home\nWelcome'), 'README.md')
      .attach('files', Buffer.from('# Flow\nDetails'), 'flow.md')
      .attach('files', validPngBuffer(), 'img.png')
      .attach('files', Buffer.from('junk'), '.DS_Store');

    expect(upRes.status).toBe(201);
    expect(upRes.body.upload.status).toBe('ready');
    expect(upRes.body.upload.markdown_count).toBe(2);
    expect(upRes.body.upload.asset_count).toBe(1);
    expect(upRes.body.upload.ignored_count).toBe(1);
    expect(upRes.body.entry_file_path).toBe('README.md');

    const filesRes = await ctx.pool.query(
      'SELECT relative_path, kind, searchable_text FROM project_files WHERE upload_id = $1 ORDER BY relative_path',
      [upRes.body.upload.id],
    );
    expect(filesRes.rows.map((r) => r.relative_path)).toEqual([
      'README.md',
      'arch/flow.md',
      'arch/img.png',
    ]);
    expect(filesRes.rows[0].searchable_text).toBe('# Home\nWelcome');
    expect(filesRes.rows[2].searchable_text).toBeNull();
  });
});
