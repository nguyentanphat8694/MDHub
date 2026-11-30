import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createOrgTestContext, insertProject, registerUser } from './helpers.js';

const ctx = createOrgTestContext();

beforeAll(async () => {
  await ctx.setup();
});

beforeEach(async () => {
  await ctx.reset();
});

afterAll(async () => {
  await ctx.teardown();
});

describe('ORG-R7 / ORG-R8 / ORG-R9: External sharing & 404 isolation', () => {
  it('test_ORG_AC4_multi_project_external_share_strict_404_isolation', async () => {
    const alice = await registerUser(ctx.app, 'alice@acme.com', 'Alice');
    const partner = await registerUser(ctx.app, 'partner@ext.io', 'Partner');

    const orgRes = await request(ctx.app)
      .post('/api/v1/orgs')
      .set('Cookie', alice.cookie)
      .send({ name: 'Acme Docs', slug: 'acme-docs' });
    const orgId = orgRes.body.organization.id;

    const p1 = await insertProject(ctx.pool, orgId, 'P1', 'p1', alice.id);
    const p2 = await insertProject(ctx.pool, orgId, 'P2', 'p2', alice.id);
    const p3 = await insertProject(ctx.pool, orgId, 'P3', 'p3', alice.id);

    const shareRes = await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/project-shares`)
      .set('Cookie', alice.cookie)
      .send({
        project_ids: [p1, p2],
        emails: ['partner@ext.io'],
      });
    expect(shareRes.status).toBe(201);
    expect(shareRes.body.shares).toHaveLength(2);

    // Partner sees P1 & P2 in Shared with me, and 0 orgs
    const ws = await request(ctx.app)
      .get('/api/v1/workspaces')
      .set('Cookie', partner.cookie);
    expect(ws.status).toBe(200);
    expect(ws.body.organizations).toHaveLength(0);
    expect(ws.body.shared_projects.map((p: { id: string }) => p.id)).toEqual(
      expect.arrayContaining([p1, p2]),
    );

    // Partner can access P1 and P2 as viewer
    const acc1 = await request(ctx.app)
      .get(`/api/v1/projects/${p1}/access`)
      .set('Cookie', partner.cookie);
    expect(acc1.status).toBe(200);
    expect(acc1.body.access.source).toBe('direct_share');
    expect(acc1.body.access.effective_role).toBe('viewer');
    expect(acc1.body.access.can_view).toBe(true);
    expect(acc1.body.access.can_edit).toBe(false);

    // Partner gets 404 on unshared P3, org details, and org members (strict isolation)
    const acc3 = await request(ctx.app)
      .get(`/api/v1/projects/${p3}/access`)
      .set('Cookie', partner.cookie);
    expect(acc3.status).toBe(404);
    expect(acc3.body.error.code).toBe('not_found');

    const orgGet = await request(ctx.app)
      .get(`/api/v1/orgs/${orgId}`)
      .set('Cookie', partner.cookie);
    expect(orgGet.status).toBe(404);

    const membersGet = await request(ctx.app)
      .get(`/api/v1/orgs/${orgId}/members`)
      .set('Cookie', partner.cookie);
    expect(membersGet.status).toBe(404);
  });
});
