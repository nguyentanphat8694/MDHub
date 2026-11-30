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

describe('ORG-R1 / ORG-R2: Create Organization & Workspaces', () => {
  it('test_ORG_AC1_create_org_owner_and_unique_slug', async () => {
    const alice = await registerUser(ctx.app, 'alice@example.com', 'Alice');

    const createRes = await request(ctx.app)
      .post('/api/v1/orgs')
      .set('Cookie', alice.cookie)
      .send({ name: 'Acme Docs', slug: 'acme-docs' });

    expect(createRes.status).toBe(201);
    expect(createRes.body.organization.name).toBe('Acme Docs');
    expect(createRes.body.organization.slug).toBe('acme-docs');
    expect(createRes.body.organization.my_role).toBe('owner');

    const ws = await request(ctx.app)
      .get('/api/v1/workspaces')
      .set('Cookie', alice.cookie);
    expect(ws.status).toBe(200);
    expect(ws.body.organizations).toHaveLength(1);
    expect(ws.body.organizations[0].slug).toBe('acme-docs');
    expect(ws.body.organizations[0].my_role).toBe('owner');

    const bob = await registerUser(ctx.app, 'bob@example.com', 'Bob');
    const dupRes = await request(ctx.app)
      .post('/api/v1/orgs')
      .set('Cookie', bob.cookie)
      .send({ name: 'Acme Docs Copy', slug: 'acme-docs' });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('org_slug_taken');
  });
});
