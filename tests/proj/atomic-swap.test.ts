import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerUser } from '../org/helpers.js';
import { createProjTestContext } from './helpers.js';

const ctx = createProjTestContext('atomic');

beforeAll(async () => {
  await ctx.setup();
});

beforeEach(async () => {
  await ctx.reset();
});

afterAll(async () => {
  await ctx.teardown();
});

describe('PROJ-R5 / PROJ-R6: Atomic snapshot swap', () => {
  it('test_PROJ_AC5_preserves_old_snapshot_on_failure_and_swaps_atomically', async () => {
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

    // U1: valid upload with README.md
    const u1Res = await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field('manifest', JSON.stringify(['docs/README.md']))
      .attach('files', Buffer.from('# U1 README'), 'README.md');
    expect(u1Res.status).toBe(201);
    const u1Id = u1Res.body.upload.id;
    expect(u1Res.body.entry_file_path).toBe('README.md');

    // U2: fails on 3rd file (invalid UTF-8) -> U1 remains active_upload_id
    const u2Res = await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field(
        'manifest',
        JSON.stringify(['docs/a.md', 'docs/b.md', 'docs/bad.md']),
      )
      .attach('files', Buffer.from('# A'), 'a.md')
      .attach('files', Buffer.from('# B'), 'b.md')
      .attach('files', Buffer.from([0xff, 0xfe]), 'bad.md');
    expect(u2Res.status).toBe(400);

    const curAfterU2 = await request(ctx.app)
      .get(`/api/v1/projects/${projectId}/uploads/current`)
      .set('Cookie', alice.cookie);
    expect(curAfterU2.status).toBe(200);
    expect(curAfterU2.body.active_upload.id).toBe(u1Id);
    expect(curAfterU2.body.entry_file_path).toBe('README.md');

    // U3: valid upload without README.md -> swaps atomically, U1 -> superseded, entry_file_path -> guide/intro.md
    const u3Res = await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field(
        'manifest',
        JSON.stringify(['docs/guide/setup.md', 'docs/guide/intro.md']),
      )
      .attach('files', Buffer.from('# Setup'), 'setup.md')
      .attach('files', Buffer.from('# Intro'), 'intro.md');
    expect(u3Res.status).toBe(201);
    const u3Id = u3Res.body.upload.id;
    expect(u3Res.body.entry_file_path).toBe('guide/intro.md');

    const u1Status = await ctx.pool.query(
      'SELECT status FROM project_uploads WHERE id = $1',
      [u1Id],
    );
    expect(u1Status.rows[0].status).toBe('superseded');

    const curAfterU3 = await request(ctx.app)
      .get(`/api/v1/projects/${projectId}/uploads/current`)
      .set('Cookie', alice.cookie);
    expect(curAfterU3.body.active_upload.id).toBe(u3Id);
    expect(curAfterU3.body.entry_file_path).toBe('guide/intro.md');
  });
});
