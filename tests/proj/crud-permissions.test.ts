import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerUser } from '../org/helpers.js';
import { createProjTestContext } from './helpers.js';

const ctx = createProjTestContext('crud');

beforeAll(async () => {
  await ctx.setup();
});

beforeEach(async () => {
  await ctx.reset();
});

afterAll(async () => {
  await ctx.teardown();
});

describe('PROJ-R1 / PROJ-R2: Project CRUD & permissions', () => {
  it('test_PROJ_AC1_owner_admin_crud_and_member_403_external_404', async () => {
    const alice = await registerUser(ctx.app, 'alice@acme.com', 'Alice');
    const bob = await registerUser(ctx.app, 'bob@acme.com', 'Bob');
    const outsider = await registerUser(ctx.app, 'outsider@ext.io', 'Outsider');

    const orgRes = await request(ctx.app)
      .post('/api/v1/orgs')
      .set('Cookie', alice.cookie)
      .send({ name: 'Acme Docs', slug: 'acme-docs' });
    const orgId = orgRes.body.organization.id;

    await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/members`)
      .set('Cookie', alice.cookie)
      .send({ emails: ['bob@acme.com'], role: 'member' });

    // Alice (owner) creates project -> 201 with active_upload_id = null
    const createRes = await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/projects`)
      .set('Cookie', alice.cookie)
      .send({ name: 'System Guide', slug: 'system-guide' });
    expect(createRes.status).toBe(201);
    expect(createRes.body.project.active_upload_id).toBeNull();
    const projectId = createRes.body.project.id;

    // Duplicate slug -> 409 project_slug_taken
    const dupRes = await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/projects`)
      .set('Cookie', alice.cookie)
      .send({ name: 'System Guide 2', slug: 'system-guide' });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('project_slug_taken');

    // Bob (member) cannot create, update, or delete -> 403 insufficient_org_role
    const bobCreate = await request(ctx.app)
      .post(`/api/v1/orgs/${orgId}/projects`)
      .set('Cookie', bob.cookie)
      .send({ name: 'Bob Project', slug: 'bob-proj' });
    expect(bobCreate.status).toBe(403);
    expect(bobCreate.body.error.code).toBe('insufficient_org_role');

    const bobPatch = await request(ctx.app)
      .patch(`/api/v1/projects/${projectId}`)
      .set('Cookie', bob.cookie)
      .send({ name: 'Hacked' });
    expect(bobPatch.status).toBe(403);
    expect(bobPatch.body.error.code).toBe('insufficient_org_role');

    const bobDel = await request(ctx.app)
      .delete(`/api/v1/projects/${projectId}`)
      .set('Cookie', bob.cookie);
    expect(bobDel.status).toBe(403);
    expect(bobDel.body.error.code).toBe('insufficient_org_role');

    // Outsider gets 404 not_found on delete
    const outDel = await request(ctx.app)
      .delete(`/api/v1/projects/${projectId}`)
      .set('Cookie', outsider.cookie);
    expect(outDel.status).toBe(404);
    expect(outDel.body.error.code).toBe('not_found');

    // Alice deletes project -> 204
    const aliceDel = await request(ctx.app)
      .delete(`/api/v1/projects/${projectId}`)
      .set('Cookie', alice.cookie);
    expect(aliceDel.status).toBe(204);
  });
});
