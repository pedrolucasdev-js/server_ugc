import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { ProductController } from '../controllers/product.controller.js';
import { productSchemas } from '../docs/swagger.config.js';
import {
  ICreateProductDTO,
  IProductQueryDTO,
  IUpdateProductDTO,
} from '../interfaces/product.interface.js';
import { ProductRepository } from '../repositories/product.repository.js';
import { ProductService } from '../services/product.service.js';

// Repositório de produtos
const productRepository = new ProductRepository();
const productService = new ProductService(productRepository);
const productController = new ProductController(productService);

export const productRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  fastify.get<{ Querystring: IProductQueryDTO }>(
    '/',
    { schema: productSchemas.list },
    productController.list,
  );

  fastify.get<{ Querystring: IProductQueryDTO }>(
    '/mine',
    {
      schema: {
        ...productSchemas.list,
        summary: 'Listar estoque do usuário autenticado',
      },
    },
    productController.listMine,
  );

  fastify.get<{ Params: { id: string } }>(
    '/mine/:id',
    productController.getMineById,
  );

  fastify.post<{ Body: ICreateProductDTO }>(
    '/',
    { schema: productSchemas.create },
    productController.create,
  );

  fastify.get<{ Params: { id: string } }>(
    '/:id',
    { schema: productSchemas.getById },
    productController.getById,
  );

  fastify.put<{ Params: { id: string }; Body: IUpdateProductDTO }>(
    '/:id',
    { schema: productSchemas.update },
    productController.edit,
  );

  fastify.delete<{ Params: { id: string } }>('/:id', productController.delete);

  // Download do Modelo 3D ou Pacote de Arquivos 3D
  fastify.get<{
    Params: { id: string };
    Querystring: { fileIndex?: string; filename?: string };
  }>('/:id/download-3d', productController.download3d);
};
