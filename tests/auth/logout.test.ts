import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, extractSessionCookie } from './helpers.js';

const ctx = createTestContext();

beforeAll(async () => {
  await ctx.setup();
});

beforeEach(async () => {
  await ctx.reset();
});

afterAll(async () => {
  await ctx.teardown();
});

describe('AUTH-R5 / AUTH-API4: Logout', () => {
  it('test_AUTH_AC5_logout_revokes_session_idempotently', async () => {
    const reg = await request(ctx.app).post('/api/v1/auth/register').send({
      email: 'alice@example.com',
      display_name: 'Alice',
      password: 'password123',
    });
    const { cookieHeader } = extractSessionCookie(reg.headers['set-cookie']);

    const out = await request(ctx.app)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader)
      .send({});
    expect(out.status).toBe(204);
    const cleared = extractSessionCookie(out.headers['set-cookie']);
    expect(cleared.rawHeader).toContain('Max-Age=0');

    // Old token must now be rejected
    const me = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Cookie', cookieHeader);
    expect(me.status).toBe(401);
    expect(me.body.error.code).toBe('unauthenticated');

    // Idempotent logout without cookie
    const out2 = await request(ctx.app).post('/api/v1/auth/logout').send({});
    expect(out2.status).toBe(204);
  });
});
