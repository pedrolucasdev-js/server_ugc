import { FastifyReply, FastifyRequest } from 'fastify';
import {
  ICreateOrderDTO,
  IOrder,
  IOrderItem,
} from '../interfaces/order.interface.js';
import { INotification } from '../interfaces/notification.interface.js';
import { IApiResponse } from '../interfaces/http.interface.js';
import { OrderService } from '../services/order.service.js';
import { AppError } from '../errors/app-error.js';
import { getAuthUser } from '../utils/auth.util.js';

export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  private getAuthUserId(request: FastifyRequest): number {
    return getAuthUser(request)?.user_id ?? 0;
  }

  /**
   * Finaliza uma compra criando um pedido e notificando os criadores
   */
  public checkout = async (
    request: FastifyRequest<{ Body: ICreateOrderDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = this.getAuthUserId(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar logado para finalizar uma compra.',
      );
    }

    const order = await this.orderService.checkout(userId, request.body);

    const response: IApiResponse<IOrder> = {
      success: true,
      message: 'Compra finalizada com sucesso! Itens prontos para download.',
      data: order,
      timestamp: new Date().toISOString(),
    };

    reply.status(201).send(response);
  };

  /**
   * Histórico de pedidos do comprador
   */
  public myOrders = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = this.getAuthUserId(request);
    if (!userId) {
      throw AppError.unauthorized('Usuário não autenticado.');
    }

    const orders = await this.orderService.getBuyerOrders(userId);

    const response: IApiResponse<IOrder[]> = {
      success: true,
      data: orders,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  /**
   * Histórico de vendas do vendedor/criador
   */
  public sellerSales = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = this.getAuthUserId(request);
    if (!userId) {
      throw AppError.unauthorized('Usuário não autenticado.');
    }

    const sales = await this.orderService.getSellerSales(userId);

    const response: IApiResponse<IOrderItem[]> = {
      success: true,
      data: sales,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  /**
   * Métricas avançadas, gráficos de vendas e ranking de produtos do criador
   */
  public sellerAnalytics = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = this.getAuthUserId(request);
    if (!userId) {
      throw AppError.unauthorized('Usuário não autenticado.');
    }

    const analytics = await this.orderService.getSellerAnalytics(userId);

    const response: IApiResponse<typeof analytics> = {
      success: true,
      data: analytics,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  /**
   * Notificações do usuário (Vendas e Alertas)
   */
  public listNotifications = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = this.getAuthUserId(request);
    if (!userId) {
      throw AppError.unauthorized('Usuário não autenticado.');
    }

    const notifs = await this.orderService.getNotifications(userId);

    const response: IApiResponse<INotification[]> = {
      success: true,
      data: notifs,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  /**
   * Marcar notificação como lida
   */
  public markAsRead = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = this.getAuthUserId(request);
    const id = Number(request.params.id);

    await this.orderService.markAsRead(id, userId);

    const response: IApiResponse<{ read: boolean }> = {
      success: true,
      data: { read: true },
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  /**
   * Marcar todas as notificações como lidas
   */
  public markAllAsRead = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = this.getAuthUserId(request);

    await this.orderService.markAllAsRead(userId);

    const response: IApiResponse<{ all_read: boolean }> = {
      success: true,
      data: { all_read: true },
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  /**
   * Registra que o comprador realizou o download dos arquivos 3D do pedido,
   * revogando imediatamente o direito ao reembolso do produto.
   */
  public markDownloaded = async (
    request: FastifyRequest<{
      Params: { id: string };
      Body?: { order_item_id?: number };
    }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = this.getAuthUserId(request);
    const orderId = Number(request.params.id);
    const orderItemId = request.body?.order_item_id;

    await this.orderService.markDownloaded(orderId, userId, orderItemId);

    const response: IApiResponse<{ downloaded: boolean }> = {
      success: true,
      message:
        'Download registrado. Conforme as regras de ativos digitais, o direito ao reembolso foi revogado.',
      data: { downloaded: true },
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };
}
