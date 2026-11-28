/** Shared test helpers: app instance, user factories, authenticated agents. */
import request from 'supertest';
import { createApp } from '../src/app';
import { User } from '../src/models';
import { hashPassword } from '../src/services/auth.service';
import { signAccessToken } from '../src/middleware/auth';

export const app = createApp();

let counter = 0;

export async function createUser(role: 'customer' | 'admin' = 'customer', overrides: Record<string, unknown> = {}) {
  counter++;
  const password = 'Passw0rd!x';
  const user = await User.create({
    name: `${role === 'admin' ? 'Admin' : 'Customer'} ${counter}`,
    email: `${role}${counter}-${Date.now()}@test.local`,
    passwordHash: await hashPassword(password),
    role,
    ...overrides,
  });
  const token = signAccessToken(user as never);
  return { user, password, token, auth: { Authorization: `Bearer ${token}` } };
}

export const api = () => request(app);
