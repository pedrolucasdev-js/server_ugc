import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';
import { AppError } from '../errors/app-error.js';
import { prisma } from '../lib/prisma.js';
import { getAuthUser } from '../utils/auth.util.js';
import {
  createCoupon,
  CouponInput,
  deleteCoupon,
  listCoupons,
  parseCouponInput,
  updateCoupon,
} from '../services/coupon.service.js';

/** Somente o master (ou administrador) gerencia cupons. */
async function requireMaster(request: FastifyRequest) {
  const session = getAuthUser(request);
  if (!session) throw AppError.unauthorized();
  const user = await prisma.user.findUnique({
    where: { user_id: session.user_id },
    select: { role: true, masterrole: true, status: true },
  });
  if (
    user?.status !== 'active' ||
    (!user.masterrole && user.role !== 'admin')
  ) {
    throw AppError.forbidden('Acesso restrito ao Master.');
  }
  return session.user_id;
}

function parseId(value: string) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647)
    throw AppError.badRequest('Cupom inválido.');
  return id;
}

export const couponRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  fastify.addHook('onSend', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
  });

  fastify.get('/', async (request) => {
    await requireMaster(request);
    return { success: true, data: await listCoupons() };
  });

  fastify.post('/', { bodyLimit: 8192 }, async (request, reply) => {
    const userId = await requireMaster(request);
    const input = parseCouponInput(request.body) as CouponInput;
    reply.status(201);
    return {
      success: true,
      message: 'Cupom criado.',
      data: await createCoupon(input, userId),
    };
  });

  fastify.put<{ Params: { id: string } }>(
    '/:id',
    { bodyLimit: 8192 },
    async (request) => {
      await requireMaster(request);
      const input = parseCouponInput(request.body, true);
      return {
        success: true,
        message: 'Cupom atualizado.',
        data: await updateCoupon(parseId(request.params.id), input),
      };
    },
  );

  fastify.delete<{ Params: { id: string } }>('/:id', async (request) => {
    await requireMaster(request);
    const result = await deleteCoupon(parseId(request.params.id));
    return {
      success: true,
      message: result.deleted
        ? 'Cupom excluído.'
        : 'O cupom já foi usado em pedidos, então foi desativado.',
      data: result,
    };
  });
};
