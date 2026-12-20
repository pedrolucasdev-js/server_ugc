import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';

const PARTNER_TYPES = ['creator', 'brand', 'agency', 'other'] as const;
const STATUSES = ['new', 'contacting', 'approved', 'rejected'] as const;

interface PartnershipBody {
  name: string;
  email: string;
  phone?: string;
  message: string;
  partner_type?: (typeof PARTNER_TYPES)[number];
  link?: string;
}

interface PartnershipUpdateBody {
  status?: (typeof STATUSES)[number];
  admin_notes?: string | null;
}

const publicFields = {
  id: true,
  name: true,
  email: true,
  phone: true,
  message: true,
  partner_type: true,
  link: true,
  status: true,
  admin_notes: true,
  created_at: true,
  updated_at: true,
} as const;

/** Só administradores e criadores Master ativos acompanham as propostas. */
async function assertCanManage(request: FastifyRequest) {
  const claims = request.user as { user_id?: number; sub?: string };
  const userId = Number(claims.user_id ?? claims.sub);
  if (!Number.isSafeInteger(userId) || userId <= 0)
    throw AppError.unauthorized();

  const user = await prisma.user.findUnique({
    where: { user_id: userId },
    select: { role: true, masterrole: true, status: true },
  });
  if (
    user?.status !== 'active' ||
    (user.role !== 'admin' && !(user.role === 'creator' && user.masterrole))
  ) {
    throw AppError.forbidden();
  }
}

export const partnershipRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/',
    {
      onRequest: async (request) => {
        await request.jwtVerify();
      },
    },
    async (request, reply) => {
      await assertCanManage(request);
      const data = await prisma.partnershipRequest.findMany({
        orderBy: { id: 'desc' },
        take: 200,
        select: publicFields,
      });
      return reply
        .header('Cache-Control', 'no-store')
        .send({ success: true, data });
    },
  );

  fastify.patch<{ Params: { id: string }; Body: PartnershipUpdateBody }>(
    '/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', pattern: '^[0-9]+$' } },
        },
        body: {
          type: 'object',
          minProperties: 1,
          additionalProperties: false,
          properties: {
            status: { type: 'string', enum: [...STATUSES] },
            admin_notes: { type: ['string', 'null'], maxLength: 2000 },
          },
        },
      },
      onRequest: async (request) => {
        await request.jwtVerify();
      },
    },
    async (request, reply) => {
      await assertCanManage(request);
      const id = Number(request.params.id);
      if (!Number.isSafeInteger(id) || id <= 0)
        throw AppError.badRequest('Proposta inválida.');

      const exists = await prisma.partnershipRequest.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!exists) throw AppError.notFound('Proposta não encontrada.');

      const { status, admin_notes } = request.body;
      const data = await prisma.partnershipRequest.update({
        where: { id },
        data: {
          ...(status !== undefined && { status }),
          ...(admin_notes !== undefined && {
            admin_notes: admin_notes?.trim() || null,
          }),
        },
        select: publicFields,
      });
      return reply.send({ success: true, data });
    },
  );

  fastify.delete<{ Params: { id: string } }>(
    '/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', pattern: '^[0-9]+$' } },
        },
      },
      onRequest: async (request) => {
        await request.jwtVerify();
      },
    },
    async (request, reply) => {
      await assertCanManage(request);
      const id = Number(request.params.id);
      if (!Number.isSafeInteger(id) || id <= 0)
        throw AppError.badRequest('Proposta inválida.');

      const { count } = await prisma.partnershipRequest.deleteMany({
        where: { id },
      });
      if (count === 0) throw AppError.notFound('Proposta não encontrada.');
      return reply.send({ success: true });
    },
  );

  fastify.post<{ Body: PartnershipBody }>(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name', 'email', 'message'],
          properties: {
            name: { type: 'string', maxLength: 120 },
            email: { type: 'string', maxLength: 254 },
            phone: { type: 'string', maxLength: 120 },
            message: { type: 'string', maxLength: 3000 },
            partner_type: { type: 'string', enum: [...PARTNER_TYPES] },
            link: { type: 'string', maxLength: 300 },
          },
        },
      },
      onRequest: async (request) => {
        await request.jwtVerify();
      },
    },
    async (request, reply) => {
      const claims = request.user as {
        user_id?: number;
        sub?: string;
        role?: string;
      };
      const userId = Number(claims.user_id ?? claims.sub);
      if (!Number.isSafeInteger(userId) || userId <= 0)
        throw AppError.unauthorized();
      if (!claims.role || !['buyer', 'creator', 'admin'].includes(claims.role))
        throw AppError.forbidden();

      const name = request.body.name.trim();
      const email = request.body.email.trim();
      const message = request.body.message.trim();
      if (!name || !message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw AppError.badRequest(
          'Preencha o nome, um e-mail válido e a proposta de parceria.',
        );
      }

      const link = request.body.link?.trim() || null;
      if (link && !/^https?:\/\/[^\s]+$/i.test(link)) {
        throw AppError.badRequest(
          'Informe o link completo, começando com http:// ou https://.',
        );
      }

      const phone = request.body.phone?.trim() || null;
      const partner_type = request.body.partner_type ?? 'other';
      await prisma.partnershipRequest.create({
        data: {
          submitted_by: userId,
          name,
          email,
          phone,
          message,
          partner_type,
          link,
        },
      });
      return reply.code(201).send({ success: true });
    },
  );
};
