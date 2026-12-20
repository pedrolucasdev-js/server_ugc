import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { CustomOrderController } from '../controllers/custom-order.controller.js';
import { CustomOrderRepository } from '../repositories/custom-order.repository.js';
import { CustomOrderService } from '../services/custom-order.service.js';
import {
  ICreateCustomOrderDTO,
  IUpdateCustomOrderStatusDTO,
} from '../interfaces/custom-order.interface.js';

const customOrderRepository = new CustomOrderRepository();
const customOrderService = new CustomOrderService(customOrderRepository);
const customOrderController = new CustomOrderController(customOrderService);

export const customOrderRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  // Criar pedido personalizado (proposta com orçamento, prazo, referências)
  fastify.post<{ Body: ICreateCustomOrderDTO }>(
    '/',
    customOrderController.create,
  );

  // Pedidos personalizados solicitados pelo comprador logado
  fastify.get('/my-orders', customOrderController.myOrders);

  // Pedidos personalizados recebidos pelo criador/vendedor logado
  fastify.get('/seller-orders', customOrderController.sellerOrders);

  // Detalhe de um pedido personalizado
  fastify.get<{ Params: { id: string } }>(
    '/:id',
    customOrderController.getById,
  );

  // Atualizar status do pedido (aceitar, iniciar produção, marcar concluído, recusar)
  fastify.patch<{ Params: { id: string }; Body: IUpdateCustomOrderStatusDTO }>(
    '/:id/status',
    customOrderController.updateStatus,
  );
};
