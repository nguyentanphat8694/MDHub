import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { renderSafeMarkdown } from '../../src/web/features/viewer/markdown-pipeline.js';
import { registerUser } from '../org/helpers.js';
import { createProjTestContext, validPngBuffer } from '../proj/helpers.js';

const ctx = createProjTestContext('viewer-xss');

beforeAll(async () => {
  await ctx.setup();
});

beforeEach(async () => {
  await ctx.reset();
});

afterAll(async () => {
  await ctx.teardown();
});

describe('VIEWER-R1 / VIEWER-R2: Render, XSS sanitization, assets & 404 guard', () => {
  it('test_VIEWER_AC1_gfm_toc_asset_and_xss_stripped_with_404_guard', async () => {
    const alice = await registerUser(ctx.app, 'alice@acme.com', 'Alice');
    const partner = await registerUser(ctx.app, 'partner@ext.io', 'Partner');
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

    const mdContent = [
      '# System Guide',
      '',
      '## Architecture',
      '',
      '| Col1 | Col2 |',
      '|---|---|',
      '| A | B |',
      '',
      '![Diagram](./arch/img.png)',
      '',
      '<script>window.xss=1</script>',
      '<img src="x" onerror="window.xss=2">',
      '[Click](javascript:alert(1))',
    ].join('\n');

    await request(ctx.app)
      .post(`/api/v1/projects/${projectId}/uploads`)
      .set('Cookie', alice.cookie)
      .field('manifest', JSON.stringify(['docs/README.md', 'docs/arch/img.png']))
      .attach('files', Buffer.from(mdContent), 'README.md')
      .attach('files', validPngBuffer(), 'img.png');

    // Share with partner@ext.io
    const shareRes = await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/project-shares`)
      .set('Cookie', alice.cookie)
      .send({ project_ids: [projectId], emails: ['partner@ext.io'] });
    const shareId = shareRes.body.shares[0].id;

    // Partner fetches tree -> can_edit=false, org_slug=null
    const treeRes = await request(ctx.app)
      .get(`/api/v1/projects/${projectId}/tree`)
      .set('Cookie', partner.cookie);
    expect(treeRes.status).toBe(200);
    expect(treeRes.body.project.can_edit).toBe(false);
    expect(treeRes.body.project.org_slug).toBeNull();
    expect(treeRes.body.entry_file_path).toBe('README.md');

    // Partner fetches blob + ETag 304 check
    const blobRes = await request(ctx.app)
      .get(`/api/v1/projects/${projectId}/blob?path=README.md`)
      .set('Cookie', partner.cookie);
    expect(blobRes.status).toBe(200);
    const etag = blobRes.headers.etag;
    expect(etag).toBeTruthy();

    const notMod = await request(ctx.app)
      .get(`/api/v1/projects/${projectId}/blob?path=README.md`)
      .set('Cookie', partner.cookie)
      .set('If-None-Match', etag);
    expect(notMod.status).toBe(304);

    // Partner fetches asset with CSP default-src 'none' & nosniff
    const assetRes = await request(ctx.app)
      .get(`/api/v1/projects/${projectId}/asset?path=arch%2Fimg.png`)
      .set('Cookie', partner.cookie);
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers['content-type']).toContain('image/png');
    expect(assetRes.headers['content-security-policy']).toBe("default-src 'none'");
    expect(assetRes.headers['x-content-type-options']).toBe('nosniff');

    // Verify client Markdown pipeline strips XSS & generates TOC + asset URL
    const rendered = await renderSafeMarkdown(
      blobRes.body.content,
      'README.md',
      projectId,
    );
    expect(rendered.html).not.toContain('<script');
    expect(rendered.html).not.toContain('onerror');
    expect(rendered.html).not.toContain('javascript:');
    expect(rendered.html).toContain('<table>');
    expect(rendered.html).toContain(
      `/api/v1/projects/${projectId}/asset?path=arch%2Fimg.png`,
    );
    expect(rendered.toc).toEqual([
      { level: 2, text: 'Architecture', id: 'architecture' },
    ]);

    // Stranger gets 404
    const strangerTree = await request(ctx.app)
      .get(`/api/v1/projects/${projectId}/tree`)
      .set('Cookie', stranger.cookie);
    expect(strangerTree.status).toBe(404);

    // Revoke partner share -> even with ETag, partner gets 404 (not 304)
    await request(ctx.app)
      .delete(`/api/v1/orgs/${orgId}/project-shares/${shareId}`)
      .set('Cookie', alice.cookie);

    const revokedBlob = await request(ctx.app)
      .get(`/api/v1/projects/${projectId}/blob?path=README.md`)
      .set('Cookie', partner.cookie)
      .set('If-None-Match', etag);
    expect(revokedBlob.status).toBe(404);
  });
});
