import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { CategoryController } from '../controllers/category.controller.js';
import {
  ICategoryActor,
  ICreateCategoryDTO,
  ICategoryQueryDTO,
  IUpdateCategoryDTO,
} from '../interfaces/category.interface.js';
import { CategoryRepository } from '../repositories/category.repository.js';
import { CategoryService } from '../services/category.service.js';
import { AppError } from '../errors/app-error.js';
import { prisma } from '../lib/prisma.js';
import { getAuthUser } from '../utils/auth.util.js';
import type { FastifyRequest } from 'fastify';

const categoryRepository = new CategoryRepository();
const categoryService = new CategoryService(categoryRepository);
const categoryController = new CategoryController(categoryService, getActor);

const actors = new WeakMap<FastifyRequest, ICategoryActor>();

/**
 * Vendedores (creator) e administradores ativos podem gerenciar categorias.
 * O que cada um pode fazer (master x vendedor) é decidido no CategoryService.
 */
async function requireCategoryEditor(request: FastifyRequest) {
  const session = getAuthUser(request);
  if (!session) throw AppError.unauthorized();
  const user = await prisma.user.findUnique({
    where: { user_id: session.user_id },
    select: { status: true, role: true, masterrole: true },
  });
  if (user?.status !== 'active' || (user.role !== 'admin' && user.role !== 'creator')) {
    throw AppError.forbidden();
  }
  actors.set(request, {
    user_id: session.user_id,
    isMaster: user.role === 'admin' || user.masterrole,
  });
}

function getActor(request: FastifyRequest): ICategoryActor {
  const actor = actors.get(request);
  if (!actor) throw AppError.unauthorized();
  return actor;
}

export const categoryRoutes: FastifyPluginAsync = async (fastify: FastifyInstance): Promise<void> => {
  fastify.get<{ Querystring: ICategoryQueryDTO }>(
    '/',
    categoryController.list
  );

  fastify.post<{ Body: ICreateCategoryDTO }>(
    '/',
    { onRequest: requireCategoryEditor },
    categoryController.create
  );

  fastify.get<{ Params: { id: string } }>(
    '/:id',
    categoryController.getById
  );

  fastify.put<{ Params: { id: string }; Body: IUpdateCategoryDTO }>(
    '/:id',
    { onRequest: requireCategoryEditor },
    categoryController.edit
  );

  fastify.delete<{ Params: { id: string } }>(
    '/:id',
    { onRequest: requireCategoryEditor },
    categoryController.delete
  );
};
