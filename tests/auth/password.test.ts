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

describe('AUTH-R6 / AUTH-API5: Change password', () => {
  it('test_AUTH_AC6_change_password_revokes_other_sessions', async () => {
    const reg = await request(ctx.app).post('/api/v1/auth/register').send({
      email: 'alice@example.com',
      display_name: 'Alice',
      password: 'old-password-123',
    });
    const s1 = extractSessionCookie(reg.headers['set-cookie']);

    const login2 = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'alice@example.com',
      password: 'old-password-123',
    });
    const s2 = extractSessionCookie(login2.headers['set-cookie']);

    const wrongCur = await request(ctx.app)
      .post('/api/v1/auth/password')
      .set('Cookie', s1.cookieHeader)
      .send({
        current_password: 'wrong-password',
        new_password: 'new-password-456',
      });
    expect(wrongCur.status).toBe(401);
    expect(wrongCur.body.error.code).toBe('invalid_current_password');

    const change = await request(ctx.app)
      .post('/api/v1/auth/password')
      .set('Cookie', s1.cookieHeader)
      .send({
        current_password: 'old-password-123',
        new_password: 'new-password-456',
      });
    expect(change.status).toBe(200);
    expect(change.body.revoked_other_sessions).toBe(1);

    // S1 remains valid
    const me1 = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Cookie', s1.cookieHeader);
    expect(me1.status).toBe(200);

    // S2 is immediately revoked
    const me2 = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Cookie', s2.cookieHeader);
    expect(me2.status).toBe(401);
    expect(me2.body.error.code).toBe('unauthenticated');

    // Can log in with new_password
    const loginNew = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'alice@example.com',
      password: 'new-password-456',
    });
    expect(loginNew.status).toBe(200);
  });
});
