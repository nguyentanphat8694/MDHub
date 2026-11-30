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

describe('AUTH-R4 / AUTH-API3: Session & sliding renewal', () => {
  it('test_AUTH_AC4_me_sliding_renewal_and_revoked_401', async () => {
    const reg = await request(ctx.app).post('/api/v1/auth/register').send({
      email: 'alice@example.com',
      display_name: 'Alice',
      password: 'password123',
    });
    const { cookieHeader } = extractSessionCookie(reg.headers['set-cookie']);

    // Simulate session created 3 days ago (remaining 27d < 29d threshold)
    await ctx.pool.query(
      "UPDATE sessions SET created_at = now() - interval '3 days', expires_at = now() + interval '27 days'",
    );

    const beforeRes = await ctx.pool.query('SELECT expires_at FROM sessions LIMIT 1');
    const prevExpires = new Date(beforeRes.rows[0].expires_at).getTime();

    const me = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Cookie', cookieHeader);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('alice@example.com');

    const newExpires = new Date(me.body.session.expires_at).getTime();
    expect(newExpires).toBeGreaterThan(prevExpires);

    // Verify 90-day lifetime cap from created_at
    await ctx.pool.query(
      "UPDATE sessions SET created_at = now() - interval '85 days', expires_at = now() + interval '10 days'",
    );
    const cappedMe = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Cookie', cookieHeader);
    expect(cappedMe.status).toBe(200);

    const rowAfterCap = await ctx.pool.query(
      'SELECT created_at, expires_at FROM sessions LIMIT 1',
    );
    const diffDays =
      (new Date(rowAfterCap.rows[0].expires_at).getTime() -
        new Date(rowAfterCap.rows[0].created_at).getTime()) /
      (24 * 60 * 60 * 1000);
    expect(diffDays).toBeCloseTo(90, 2);

    // Revoke session -> 401 unauthenticated + Set-Cookie Max-Age=0
    await ctx.pool.query('UPDATE sessions SET revoked_at = now()');
    const revokedMe = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Cookie', cookieHeader);
    expect(revokedMe.status).toBe(401);
    expect(revokedMe.body.error.code).toBe('unauthenticated');
    const cleared = extractSessionCookie(revokedMe.headers['set-cookie']);
    expect(cleared.rawHeader).toContain('Max-Age=0');
  });
});
