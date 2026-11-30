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

describe('AUTH-R2 / AUTH-API2: Login', () => {
  it('test_AUTH_AC2_login_active_invalid_and_disabled', async () => {
    await request(ctx.app).post('/api/v1/auth/register').send({
      email: 'alice@example.com',
      display_name: 'Alice',
      password: 'correct-horse-battery',
    });

    const ok = await request(ctx.app).post('/api/v1/auth/login').send({
      email: '  Alice@Example.COM ',
      password: 'correct-horse-battery',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe('alice@example.com');
    extractSessionCookie(ok.headers['set-cookie']);

    const wrongPw = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'alice@example.com',
      password: 'wrong-password',
    });
    expect(wrongPw.status).toBe(401);
    expect(wrongPw.body.error.code).toBe('invalid_credentials');

    const unknownEmail = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'nobody@example.com',
      password: 'wrong-password',
    });
    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body.error.code).toBe('invalid_credentials');

    await ctx.pool.query(
      "UPDATE users SET status = 'disabled' WHERE email = 'alice@example.com'",
    );

    const disabled = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'alice@example.com',
      password: 'correct-horse-battery',
    });
    expect(disabled.status).toBe(403);
    expect(disabled.body.error.code).toBe('account_disabled');
  });

  it('test_AUTH_CSRF_rejects_mismatched_origin', async () => {
    const res = await request(ctx.app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example.com')
      .send({ email: 'a@b.com', password: 'password123' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('csrf_invalid_origin');
  });
});
