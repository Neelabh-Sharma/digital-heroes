import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, createUser } from './helpers';
import * as authService from '../src/services/auth.service';
import { User } from '../src/models';

const agent = () => request.agent(app);

describe('Authentication', () => {
  it('registers a customer, sets an httpOnly refresh cookie and returns an access token', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Asha Rao', email: 'asha@example.com', password: 'Str0ngPass' });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.role).toBe('customer');
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.accessToken).toBeTypeOf('string');
    const cookie = res.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toMatch(/dh_rt=/);
    expect(cookie).toMatch(/HttpOnly/i);
    const stored = await User.findOne({ email: 'asha@example.com' }).select('+passwordHash');
    expect(stored!.passwordHash).toMatch(/^\$2[aby]\$12\$/); // bcrypt, cost 12
  });

  it('cannot self-register as admin', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Mallory', email: 'mallory@example.com', password: 'Str0ngPass', role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('customer');
  });

  it('rejects duplicate email and weak passwords', async () => {
    const dup = await request(app).post('/api/v1/auth/register').send({ name: 'Asha', email: 'asha@example.com', password: 'Str0ngPass' });
    expect(dup.status).toBe(409);
    const weak = await request(app).post('/api/v1/auth/register').send({ name: 'Bob', email: 'bob@example.com', password: 'short' });
    expect(weak.status).toBe(422);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('logs in, refreshes with rotation and detects refresh-token reuse', async () => {
    const a = agent();
    const login = await a.post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'Str0ngPass' });
    expect(login.status).toBe(200);
    const firstCookie = login.headers['set-cookie'][0].split(';')[0];

    const r1 = await a.post('/api/v1/auth/refresh').set('X-DH-Client', 'web');
    expect(r1.status).toBe(200);
    expect(r1.body.data.accessToken).toBeTypeOf('string');

    // Replaying the first (now rotated) token revokes the whole family.
    const replay = await request(app).post('/api/v1/auth/refresh').set('X-DH-Client', 'web').set('Cookie', firstCookie);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_REUSED');
    const after = await a.post('/api/v1/auth/refresh').set('X-DH-Client', 'web');
    expect(after.status).toBe(401);
  });

  it('refuses refresh without the CSRF client header', async () => {
    const res = await request(app).post('/api/v1/auth/refresh');
    expect(res.status).toBe(403);
  });

  it('rejects wrong password with a generic message', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'nope12345' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('protects /me and returns the profile with a valid token', async () => {
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', 'Bearer garbage')).status).toBe(401);
    const { auth, user } = await createUser();
    const me = await request(app).get('/api/v1/auth/me').set(auth);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe(user.email);
  });

  it('resets a password with a single-use token and invalidates sessions', async () => {
    const res = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'asha@example.com' });
    expect(res.status).toBe(200);
    // Unknown emails get the same response.
    const unknown = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'nobody@example.com' });
    expect(unknown.body).toEqual(res.body);

    const token = await authService.forgotPassword('asha@example.com');
    const reset = await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'NewPassw0rd' });
    expect(reset.status).toBe(200);
    const reuse = await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'OtherPassw0rd' });
    expect(reuse.status).toBe(400);
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'NewPassw0rd' });
    expect(login.status).toBe(200);
  });

  it('blocks deactivated accounts immediately', async () => {
    const { auth, user } = await createUser();
    await User.updateOne({ _id: user._id }, { isActive: false });
    const me = await request(app).get('/api/v1/auth/me').set(auth);
    expect(me.status).toBe(401);
  });
});
