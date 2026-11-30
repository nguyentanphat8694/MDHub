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

describe('ORG-R10: Revoke & cleanup on org promotion', () => {
  it('test_ORG_AC6_revoke_immediate_and_cleanup_shares_on_org_join', async () => {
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
    const shareP1 = shareRes.body.shares.find(
      (s: { project_id: string }) => s.project_id === p1,
    );

    // Revoke P1 share -> Partner immediately loses P1 access, retains P2
    const delShare = await request(ctx.app)
      .delete(`/api/v1/orgs/${orgId}/project-shares/${shareP1.id}`)
      .set('Cookie', alice.cookie);
    expect(delShare.status).toBe(204);

    const acc1After = await request(ctx.app)
      .get(`/api/v1/projects/${p1}/access`)
      .set('Cookie', partner.cookie);
    expect(acc1After.status).toBe(404);

    const acc2After = await request(ctx.app)
      .get(`/api/v1/projects/${p2}/access`)
      .set('Cookie', partner.cookie);
    expect(acc2After.status).toBe(200);

    // Promote Partner to Org member -> P2 direct share is automatically revoked
    const addMember = await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/members`)
      .set('Cookie', alice.cookie)
      .send({ emails: ['partner@ext.io'], role: 'member' });
    expect(addMember.status).toBe(201);
    const partnerMemberId = addMember.body.added[0].id;

    // Remove Partner from Org -> no leftover access to P1, P2, or P3
    const removeMember = await request(ctx.app)
      .delete(`/api/v1/orgs/${orgId}/members/${partnerMemberId}`)
      .set('Cookie', alice.cookie);
    expect(removeMember.status).toBe(204);

    for (const pid of [p1, p2, p3]) {
      const res = await request(ctx.app)
        .get(`/api/v1/projects/${pid}/access`)
        .set('Cookie', partner.cookie);
      expect(res.status).toBe(404);
    }
  });
});
