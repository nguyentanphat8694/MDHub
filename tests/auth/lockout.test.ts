import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, getUserRow } from './helpers.js';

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

describe('AUTH-R3: Account lockout', () => {
  it('test_AUTH_AC3_locks_after_5_failures_for_15m', async () => {
    await request(ctx.app).post('/api/v1/auth/register').send({
      email: 'alice@example.com',
      display_name: 'Alice',
      password: 'correct-password',
    });

    for (let i = 0; i < 5; i++) {
      const fail = await request(ctx.app).post('/api/v1/auth/login').send({
        email: 'alice@example.com',
        password: 'wrong-password',
      });
      expect(fail.status).toBe(401);
      expect(fail.body.error.code).toBe('invalid_credentials');
    }

    const lockedAttempt = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'alice@example.com',
      password: 'correct-password',
    });
    expect(lockedAttempt.status).toBe(429);
    expect(lockedAttempt.body.error.code).toBe('account_locked');
    expect(lockedAttempt.body.error.details.retry_after_seconds).toBeGreaterThan(0);

    // Simulate lockout expiration; next failure should restart count at 1 and clear locked_until
    await ctx.pool.query(
      "UPDATE users SET locked_until = now() - interval '1 second' WHERE email = 'alice@example.com'",
    );

    const postExpireFail = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'alice@example.com',
      password: 'wrong-password',
    });
    expect(postExpireFail.status).toBe(401);

    const row = await getUserRow(ctx.pool, 'alice@example.com');
    expect(row.failed_login_count).toBe(1);
    expect(row.locked_until).toBeNull();
  });
});
