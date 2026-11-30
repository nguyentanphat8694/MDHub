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

describe('ORG-R3 / ORG-R4 / ORG-R6: Org Members', () => {
  it('test_ORG_AC2_add_active_and_pending_members_view_all_projects', async () => {
    const alice = await registerUser(ctx.app, 'alice@acme.com', 'Alice');
    const bob = await registerUser(ctx.app, 'bob@acme.com', 'Bob');

    const orgRes = await request(ctx.app)
      .post('/api/v1/orgs')
      .set('Cookie', alice.cookie)
      .send({ name: 'Acme Docs', slug: 'acme-docs' });
    const orgId = orgRes.body.organization.id;

    const p1 = await insertProject(ctx.pool, orgId, 'P1', 'p1', alice.id);
    const p2 = await insertProject(ctx.pool, orgId, 'P2', 'p2', alice.id);
    const p3 = await insertProject(ctx.pool, orgId, 'P3', 'p3', alice.id);

    const addRes = await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/members`)
      .set('Cookie', alice.cookie)
      .send({
        emails: ['bob@acme.com', 'newbie@acme.com'],
        role: 'member',
      });
    expect(addRes.status).toBe(201);

    const addedBob = addRes.body.added.find(
      (m: { email: string }) => m.email === 'bob@acme.com',
    );
    const addedNewbie = addRes.body.added.find(
      (m: { email: string }) => m.email === 'newbie@acme.com',
    );
    expect(addedBob.status).toBe('active');
    expect(addedNewbie.status).toBe('pending');

    // Bob immediately sees all 3 projects
    const bobOrg = await request(ctx.app)
      .get(`/api/v1/orgs/${orgId}`)
      .set('Cookie', bob.cookie);
    expect(bobOrg.status).toBe(200);
    expect(bobOrg.body.projects.map((p: { id: string }) => p.id)).toEqual(
      expect.arrayContaining([p1, p2, p3]),
    );

    // Bob (member) cannot add members -> 403 insufficient_org_role
    const bobInvite = await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/members`)
      .set('Cookie', bob.cookie)
      .send({ emails: ['other@acme.com'], role: 'member' });
    expect(bobInvite.status).toBe(403);
    expect(bobInvite.body.error.code).toBe('insufficient_org_role');

    // Newbie registers -> pending invite activates on workspaces load
    const newbie = await registerUser(ctx.app, 'newbie@acme.com', 'Newbie');
    const newbieWs = await request(ctx.app)
      .get('/api/v1/workspaces')
      .set('Cookie', newbie.cookie);
    expect(newbieWs.status).toBe(200);
    expect(newbieWs.body.organizations).toHaveLength(1);
    expect(newbieWs.body.organizations[0].id).toBe(orgId);
    expect(newbieWs.body.organizations[0].project_count).toBe(3);

    const newbieAccess = await request(ctx.app)
      .get(`/api/v1/projects/${p1}/access`)
      .set('Cookie', newbie.cookie);
    expect(newbieAccess.status).toBe(200);
    expect(newbieAccess.body.access.can_view).toBe(true);
    expect(newbieAccess.body.access.can_edit).toBe(false);
  });
});
