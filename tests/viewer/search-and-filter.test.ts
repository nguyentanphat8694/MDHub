import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerUser } from '../org/helpers.js';
import { createProjTestContext } from '../proj/helpers.js';

const ctx = createProjTestContext('viewer-search');

beforeAll(async () => {
  await ctx.setup();
});

beforeEach(async () => {
  await ctx.reset();
});

afterAll(async () => {
  await ctx.teardown();
});

describe('VIEWER-R7 / VIEWER-API4: Full-text search on active snapshot', () => {
  it('test_VIEWER_AC5_sidebar_filter_fulltext_search_active_snapshot_and_back', async () => {
    const alice = await registerUser(ctx.app, 'alice@acme.com', 'Alice');
    const stranger = await registerUser(ctx.app, 'stranger@ext.io', 'Stranger');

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

    // Upload U1 containing "cũ_đã_xóa"
    await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field('manifest', JSON.stringify(['docs/old.md']))
      .attach('files', Buffer.from('# Old\nNội dung cũ_đã_xóa ở đây.'), 'old.md');

    // Upload U2 replacing U1
    const sharingMd = [
      '# Hướng dẫn',
      '',
      '## Chia sẻ ngoài',
      '',
      'Hệ thống cho phép chia sẻ trực tiếp 1 hoặc nhiều Project.',
    ].join('\n');

    await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field('manifest', JSON.stringify(['docs/guides/sharing.md']))
      .attach('files', Buffer.from(sharingMd), 'sharing.md');

    // Searching old U1 keyword returns 0 results
    const oldSearch = await request(ctx.app)
      .get(
        `/api/v1/projects/${projectId}/search?q=${encodeURIComponent('cũ_đã_xóa')}`,
      )
      .set('Cookie', alice.cookie);
    expect(oldSearch.status).toBe(200);
    expect(oldSearch.body.data).toHaveLength(0);

    // Searching Vietnamese phrase in U2 returns guides/sharing.md + heading_slug
    const hitSearch = await request(ctx.app)
      .get(
        `/api/v1/projects/${projectId}/search?q=${encodeURIComponent('chia sẻ trực tiếp')}`,
      )
      .set('Cookie', alice.cookie);
    expect(hitSearch.status).toBe(200);
    expect(hitSearch.body.data).toHaveLength(1);
    expect(hitSearch.body.data[0].path).toBe('guides/sharing.md');
    expect(hitSearch.body.data[0].heading_title).toBe('Chia sẻ ngoài');
    expect(hitSearch.body.data[0].heading_slug).toBe('chia-sẻ-ngoài');
    expect(hitSearch.body.data[0].line_number).toBe(5);
    expect(hitSearch.body.data[0].highlight_ranges).toHaveLength(1);

    // Unauthorized user gets 404
    const unauthSearch = await request(ctx.app)
      .get(`/api/v1/projects/${projectId}/search?q=sharing`)
      .set('Cookie', stranger.cookie);
    expect(unauthSearch.status).toBe(404);
  });
});
