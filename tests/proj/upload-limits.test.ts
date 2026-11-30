import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerUser } from '../org/helpers.js';
import { createProjTestContext, validPngBuffer } from './helpers.js';

const ctx = createProjTestContext('limits');

beforeAll(async () => {
  await ctx.setup();
});

beforeEach(async () => {
  await ctx.reset();
});

afterAll(async () => {
  await ctx.teardown();
});

describe('PROJ-R4: Upload count and size limits', () => {
  it('test_PROJ_AC4_enforces_min_md_and_size_count_limits', async () => {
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

    // 1. Only PNG, no markdown -> 400 no_markdown_files
    const noMd = await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field('manifest', JSON.stringify(['only-image.png']))
      .attach('files', validPngBuffer(), 'only-image.png');
    expect(noMd.status).toBe(400);
    expect(noMd.body.error.code).toBe('no_markdown_files');

    // 2. 3 MiB markdown file (> 2 MiB limit) -> 413 upload_limit_exceeded
    const bigMd = Buffer.alloc(3 * 1024 * 1024, 'a');
    const tooBig = await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field('manifest', JSON.stringify(['big.md']))
      .attach('files', bigMd, 'big.md');
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.error.code).toBe('upload_limit_exceeded');

    // 3. > 500 files -> 413 upload_limit_exceeded
    const req501 = request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie);
    const manifest501: string[] = [];
    for (let i = 0; i < 501; i++) {
      manifest501.push(`docs/f${i}.md`);
    }
    req501.field('manifest', JSON.stringify(manifest501));
    for (let i = 0; i < 501; i++) {
      req501.attach('files', Buffer.from(`# File ${i}`), `f${i}.md`);
    }
    const overCount = await req501;
    expect(overCount.status).toBe(413);
    expect(overCount.body.error.code).toBe('upload_limit_exceeded');
  });
});
