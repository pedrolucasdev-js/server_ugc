import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';
import { AppError } from '../errors/app-error.js';
import { getAuthUser } from '../utils/auth.util.js';
import { createRateLimiter } from '../utils/rate-limit.js';
import {
  countPendingFollowers,
  FollowAction,
  FollowStatus,
  getFollowStatus,
  listFollowers,
  listFollowing,
  listPublicFollowers,
  requestFollow,
  respondToFollower,
  unfollow,
} from '../services/follow.service.js';

const followRequestLimit = createRateLimiter(
  10,
  60 * 60 * 1000,
  'Muitos pedidos para seguir em pouco tempo. Tente de novo mais tarde.',
);

const ACTIONS: FollowAction[] = [
  'accept',
  'reject',
  'block',
  'unblock',
  'remove',
];
const LIST_STATUSES: FollowStatus[] = [
  'pending',
  'accepted',
  'rejected',
  'blocked',
];

function requireUser(request: FastifyRequest) {
  const user = getAuthUser(request);
  if (!user) throw AppError.unauthorized();
  return user.user_id;
}

function parseId(value: string, label: string) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647)
    throw AppError.badRequest(`${label} inválido.`);
  return id;
}

export const followRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  fastify.addHook('onSend', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
  });

  // ---- Público: seguidores aprovados exibidos no perfil do vendedor ----
  fastify.get<{ Params: { sellerId: string }; Querystring: { page?: string } }>(
    '/sellers/:sellerId/followers',
    async (request) => {
      const sellerId = parseId(request.params.sellerId, 'Vendedor');
      const page = Math.min(
        500,
        Math.max(1, Math.floor(Number(request.query.page) || 1)),
      );
      return { success: true, data: await listPublicFollowers(sellerId, page) };
    },
  );

  // ---- Lado do cliente ----

  // Situação do vínculo com um vendedor (e se já pode enviar mensagens)
  fastify.get<{ Params: { sellerId: string } }>(
    '/status/:sellerId',
    async (request) => {
      const userId = requireUser(request);
      return {
        success: true,
        data: await getFollowStatus(
          userId,
          parseId(request.params.sellerId, 'Vendedor'),
        ),
      };
    },
  );

  // Pedir para seguir (com apresentação opcional)
  fastify.post<{ Params: { sellerId: string }; Body: { message?: string } }>(
    '/:sellerId',
    { bodyLimit: 4096 },
    async (request) => {
      const userId = requireUser(request);
      followRequestLimit(userId);
      const sellerId = parseId(request.params.sellerId, 'Vendedor');
      return {
        success: true,
        data: await requestFollow(userId, sellerId, request.body?.message),
      };
    },
  );

  // Deixar de seguir / cancelar pedido
  fastify.delete<{ Params: { sellerId: string } }>(
    '/:sellerId',
    async (request) => {
      const userId = requireUser(request);
      return {
        success: true,
        data: await unfollow(
          userId,
          parseId(request.params.sellerId, 'Vendedor'),
        ),
      };
    },
  );

  // Vendedores que eu sigo ou pedi para seguir
  fastify.get('/following', async (request) => {
    const userId = requireUser(request);
    return { success: true, data: await listFollowing(userId) };
  });

  // ---- Lado do vendedor ----

  fastify.get<{ Querystring: { status?: string } }>(
    '/followers',
    async (request) => {
      const sellerId = requireUser(request);
      const status = (request.query.status ?? 'pending') as FollowStatus;
      if (!LIST_STATUSES.includes(status))
        throw AppError.badRequest('Filtro inválido.');
      return { success: true, data: await listFollowers(sellerId, status) };
    },
  );

  fastify.get('/followers/pending-count', async (request) => {
    const sellerId = requireUser(request);
    return {
      success: true,
      data: { pending: await countPendingFollowers(sellerId) },
    };
  });

  // Aprovar, recusar, bloquear, desbloquear ou remover um cliente
  fastify.patch<{ Params: { followerId: string }; Body: { action?: string } }>(
    '/followers/:followerId',
    { bodyLimit: 1024 },
    async (request) => {
      const sellerId = requireUser(request);
      const action = request.body?.action as FollowAction;
      if (!ACTIONS.includes(action))
        throw AppError.badRequest('Ação inválida.');
      const followerId = parseId(request.params.followerId, 'Cliente');
      return {
        success: true,
        data: await respondToFollower(sellerId, followerId, action),
      };
    },
  );
};
