import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createOrgTestContext, registerUser } from './helpers.js';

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

describe('ORG-R5: Role matrix and last-owner protection', () => {
  it('test_ORG_AC3_admin_cannot_remove_owner_and_last_owner_protected', async () => {
    const alice = await registerUser(ctx.app, 'alice@acme.com', 'Alice');
    const carol = await registerUser(ctx.app, 'carol@acme.com', 'Carol');

    const orgRes = await request(ctx.app)
      .post('/api/v1/orgs')
      .set('Cookie', alice.cookie)
      .send({ name: 'Acme Docs', slug: 'acme-docs' });
    const orgId = orgRes.body.organization.id;

    await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/members`)
      .set('Cookie', alice.cookie)
      .send({ emails: ['carol@acme.com'], role: 'admin' });

    const membersRes = await request(ctx.app)
      .get(`/api/v1/orgs/${orgId}/members`)
      .set('Cookie', alice.cookie);
    const aliceMember = membersRes.body.data.find(
      (m: { email: string }) => m.email === 'alice@acme.com',
    );

    // Carol (admin) cannot remove Alice (owner) -> 403 insufficient_org_role
    const carolDel = await request(ctx.app)
      .delete(`/api/v1/orgs/${orgId}/members/${aliceMember.id}`)
      .set('Cookie', carol.cookie);
    expect(carolDel.status).toBe(403);
    expect(carolDel.body.error.code).toBe('insufficient_org_role');

    // Alice (last owner) cannot remove herself -> 409 last_org_owner
    const aliceDel = await request(ctx.app)
      .delete(`/api/v1/orgs/${orgId}/members/${aliceMember.id}`)
      .set('Cookie', alice.cookie);
    expect(aliceDel.status).toBe(409);
    expect(aliceDel.body.error.code).toBe('last_org_owner');

    // Alice (last owner) cannot demote herself to admin -> 409 last_org_owner
    const aliceDemote = await request(ctx.app)
      .patch(`/api/v1/orgs/${orgId}/members/${aliceMember.id}`)
      .set('Cookie', alice.cookie)
      .send({ role: 'admin' });
    expect(aliceDemote.status).toBe(409);
    expect(aliceDemote.body.error.code).toBe('last_org_owner');
  });
});
