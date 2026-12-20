import Fastify from 'fastify';
import fastifyJwt from '@fastify/jwt';
import { afterEach, expect, it, vi } from 'vitest';
import { authRoutes } from './auth.routes.js';
import { AuthService } from '../services/auth.service.js';
import type { IUserWithoutPassword } from '../interfaces/user.interface.js';

const masterUser = {
  user_id: 42,
  username: 'creator',
  email: 'creator@example.test',
  role: 'creator',
  status: 'active',
  masterrole: true,
} as IUserWithoutPassword;

afterEach(() => vi.restoreAllMocks());

it('preserva a permissão Master na resposta HTTP do login', async () => {
  vi.spyOn(AuthService.prototype, 'login').mockResolvedValue({
    user: {
      ...masterUser,
      password: 'unexposed',
      password_hash: 'unexposed',
    } as IUserWithoutPassword,
    token: 'session-token',
    expiresIn: '1d',
  });
  const app = Fastify({ ajv: { customOptions: { strict: false } } });
  await app.register(authRoutes);
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/login',
      payload: { username: masterUser.username, password: 'test-password' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.user.masterrole).toBe(true);
    expect(response.json().data.user).not.toHaveProperty('password');
    expect(response.json().data.user).not.toHaveProperty('password_hash');
  } finally {
    await app.close();
  }
});

it('reserva o cadastro público para compradores e criadores e limita tentativas de login', async () => {
  const login = vi.spyOn(AuthService.prototype, 'login').mockResolvedValue({
    user: masterUser,
    token: 'session-token',
    expiresIn: '1d',
  });
  const app = Fastify({ ajv: { customOptions: { strict: false } } });
  await app.register(authRoutes);
  try {
    const registration = await app.inject({
      method: 'POST',
      url: '/register',
      payload: {
        username: 'example',
        email: 'example@example.test',
        password: 'example-password',
        role: 'admin',
      },
    });
    expect(registration.statusCode).toBe(400);

    for (let attempt = 0; attempt < 12; attempt++) {
      const response = await app.inject({
        method: 'POST',
        url: '/login',
        payload: { username: 'example', password: 'example-password' },
      });
      expect(response.statusCode).toBe(200);
    }
    const limited = await app.inject({
      method: 'POST',
      url: '/login',
      payload: { username: 'example', password: 'example-password' },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeTruthy();
    expect(login).toHaveBeenCalledTimes(12);
  } finally {
    await app.close();
  }
});

it('restringe a leitura do perfil privado ao titular autenticado', async () => {
  const getProfile = vi
    .spyOn(AuthService.prototype, 'getProfile')
    .mockResolvedValue(masterUser);
  const app = Fastify({ ajv: { customOptions: { strict: false } } });
  await app.register(fastifyJwt, { secret: 'test-only-signing-key' });
  await app.register(authRoutes);
  try {
    const headers = {
      authorization: `Bearer ${app.jwt.sign({ user_id: masterUser.user_id })}`,
    };
    expect((await app.inject({ url: '/profile/42' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/profile/43', headers })).statusCode).toBe(
      403,
    );
    const response = await app.inject({ url: '/me', headers });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.masterrole).toBe(true);
    expect(getProfile).toHaveBeenCalledExactlyOnceWith(masterUser.user_id);
  } finally {
    await app.close();
  }
});
