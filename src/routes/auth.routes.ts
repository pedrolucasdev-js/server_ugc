import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { AuthController } from '../controllers/auth.controller.js';
import { authSchemas } from '../docs/swagger.config.js';
import {
  IJwtTokenPayload,
  ILoginRequestDTO,
  IRegisterRequestDTO,
} from '../interfaces/auth.interface.js';
import { UserRepository } from '../repositories/user.repository.js';
import { AuthService } from '../services/auth.service.js';
import { AppError } from '../errors/app-error.js';

// Repositório de usuários
const userRepository = new UserRepository();

export const authRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  const signToken = (payload: IJwtTokenPayload): string =>
    fastify.jwt.sign(payload);
  const authService = new AuthService(userRepository, signToken);
  const authController = new AuthController(authService);
  const attempts = new Map<string, { count: number; expires: number }>();
  let nextCleanup = 0;

  function consumeAttempt(key: string, limit: number, windowMs: number) {
    const now = Date.now();
    if (now >= nextCleanup) {
      for (const [id, attempt] of attempts)
        if (attempt.expires <= now) attempts.delete(id);
      nextCleanup = now + 60_000;
    }
    let counter = attempts.get(key);
    if (!counter || counter.expires <= now) {
      if (attempts.size >= 50_000) return 60;
      counter = { count: 0, expires: now + windowMs };
      attempts.set(key, counter);
    }
    counter.count++;
    return counter.count > limit
      ? Math.ceil((counter.expires - now) / 1000)
      : 0;
  }

  fastify.post<{ Body: IRegisterRequestDTO }>(
    '/register',
    {
      schema: authSchemas.register,
      bodyLimit: 8192,
      onRequest: async (request, reply) => {
        const retry = consumeAttempt(`register:${request.ip}`, 20, 60_000);
        if (retry) {
          reply.header('Retry-After', retry);
          throw new AppError(
            'Muitas tentativas de cadastro. Tente novamente em instantes.',
            429,
          );
        }
      },
    },
    authController.register,
  );

  fastify.post<{ Body: ILoginRequestDTO }>(
    '/login',
    {
      schema: authSchemas.login,
      bodyLimit: 8192,
      onRequest: async (request, reply) => {
        const retry = consumeAttempt(`login:${request.ip}`, 120, 60_000);
        if (retry) {
          reply.header('Retry-After', retry);
          throw new AppError(
            'Muitas tentativas de login. Tente novamente em instantes.',
            429,
          );
        }
      },
      preHandler: async (request, reply) => {
        const identifier = (request.body.email || request.body.username || '')
          .trim()
          .toLowerCase();
        const retry = consumeAttempt(
          `account:${request.ip}:${identifier}`,
          12,
          15 * 60_000,
        );
        if (retry) {
          reply.header('Retry-After', retry);
          throw new AppError(
            'Muitas tentativas de login. Tente novamente em instantes.',
            429,
          );
        }
      },
    },
    authController.login,
  );

  fastify.get('/me', authController.getProfile);
  fastify.get<{ Params: { id: string } }>(
    '/profile/:id',
    authController.getProfile,
  );
  fastify.put('/profile', authController.updateProfile);

  // Perfil público do vendedor (informações, métricas, avaliações e catálogo)
  fastify.get<{ Params: { id: string } }>(
    '/seller/:id',
    authController.getSellerProfile,
  );
  fastify.post<{
    Params: { id: string };
    Body: { rating: number; comment?: string; product_id?: number };
  }>('/seller/:id/reviews', authController.createReview);
};
