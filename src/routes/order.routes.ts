import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { OrderController } from '../controllers/order.controller.js';
import { OrderRepository } from '../repositories/order.repository.js';
import { OrderService } from '../services/order.service.js';
import { ICreateOrderDTO } from '../interfaces/order.interface.js';

const orderRepository = new OrderRepository();
const orderService = new OrderService(orderRepository);
const orderController = new OrderController(orderService);

export const orderRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  // Criar pedido (Checkout da compra)
  fastify.post<{ Body: ICreateOrderDTO }>(
    '/',
    { bodyLimit: 16384 },
    orderController.checkout,
  );

  // Pedidos do comprador autenticado
  fastify.get('/my-orders', orderController.myOrders);

  // Vendas de produtos do criador/vendedor autenticado
  fastify.get('/sales', orderController.sellerSales);

  // Análise detalhada de vendas, gráficos e produtos mais vendidos
  fastify.get('/seller-analytics', orderController.sellerAnalytics);

  // Registrar download dos arquivos 3D e revogar direito ao reembolso
  fastify.post<{ Params: { id: string }; Body?: { order_item_id?: number } }>(
    '/:id/mark-downloaded',
    orderController.markDownloaded,
  );
};

export const notificationRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  // Listar notificações do vendedor
  fastify.get('/', orderController.listNotifications);

  // Marcar notificação individual como lida
  fastify.patch<{ Params: { id: string } }>(
    '/:id/read',
    orderController.markAsRead,
  );

  // Marcar todas as notificações como lidas
  fastify.patch('/read-all', orderController.markAllAsRead);
};
