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

describe('ORG-R7: Project share validation', () => {
  it('test_ORG_AC5_reject_org_member_share_and_cross_org_project', async () => {
    const alice = await registerUser(ctx.app, 'alice@acme.com', 'Alice');
    await registerUser(ctx.app, 'bob@acme.com', 'Bob');
    const otherOwner = await registerUser(ctx.app, 'other@corp.io', 'Other');

    const org1Res = await request(ctx.app)
      .post('/api/v1/orgs')
      .set('Cookie', alice.cookie)
      .send({ name: 'Acme Docs', slug: 'acme-docs' });
    const org1Id = org1Res.body.organization.id;

    const org2Res = await request(ctx.app)
      .post('/api/v1/orgs')
      .set('Cookie', otherOwner.cookie)
      .send({ name: 'Other Corp', slug: 'other-corp' });
    const org2Id = org2Res.body.organization.id;

    await request(ctx.app)
      .post(`/api/v1/orgs/${org1Id}/members`)
      .set('Cookie', alice.cookie)
      .send({ emails: ['bob@acme.com'], role: 'member' });

    const p1 = await insertProject(ctx.pool, org1Id, 'P1', 'p1', alice.id);
    const pOther = await insertProject(
      ctx.pool,
      org2Id,
      'P_OTHER',
      'p-other',
      otherOwner.id,
    );

    // Sharing to active org member -> 409 user_already_in_org
    const dupMember = await request(ctx.app)
      .post(`/api/v1/orgs/${org1Id}/project-shares`)
      .set('Cookie', alice.cookie)
      .send({
        project_ids: [p1],
        emails: ['bob@acme.com'],
      });
    expect(dupMember.status).toBe(409);
    expect(dupMember.body.error.code).toBe('user_already_in_org');

    // Mixing P1 + P_OTHER -> 400 project_not_in_org and atomic rollback (0 shares created)
    const crossOrg = await request(ctx.app)
      .post(`/api/v1/orgs/${org1Id}/project-shares`)
      .set('Cookie', alice.cookie)
      .send({
        project_ids: [p1, pOther],
        emails: ['partner@ext.io'],
      });
    expect(crossOrg.status).toBe(400);
    expect(crossOrg.body.error.code).toBe('project_not_in_org');

    const sharesAfter = await ctx.pool.query('SELECT * FROM project_shares');
    expect(sharesAfter.rowCount).toBe(0);
  });
});
