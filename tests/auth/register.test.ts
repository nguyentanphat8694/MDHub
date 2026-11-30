import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, extractSessionCookie, getUserRow } from './helpers.js';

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

describe('AUTH-R1 / AUTH-API1: Register', () => {
  it('test_AUTH_AC1_register_normalizes_email_and_rejects_dup', async () => {
    const res = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({
        email: '  Alice@Example.com ',
        display_name: 'Alice',
        password: 'password10',
      });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('alice@example.com');
    expect(res.body.user.display_name).toBe('Alice');
    expect(res.body.user.id).toBeTruthy();

    const { rawHeader } = extractSessionCookie(res.headers['set-cookie']);
    expect(rawHeader).toContain('HttpOnly');
    expect(rawHeader).toContain('SameSite=Lax');

    const userRow = await getUserRow(ctx.pool, 'alice@example.com');
    expect(userRow).toBeTruthy();
    expect(userRow.password_hash).toMatch(/^\$argon2id\$/);
    expect(userRow.status).toBe('active');

    const dup = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({
        email: 'alice@example.com',
        display_name: 'Alice 2',
        password: 'password10',
      });

    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('email_already_exists');
  });

  it('test_AUTH_R1_rejects_invalid_input', async () => {
    const res = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({
        email: 'not-an-email',
        display_name: '   ',
        password: 'short',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_input');
    expect(res.body.error.details.fields.email).toBeTruthy();
    expect(res.body.error.details.fields.display_name).toBeTruthy();
    expect(res.body.error.details.fields.password).toBeTruthy();
  });
});
