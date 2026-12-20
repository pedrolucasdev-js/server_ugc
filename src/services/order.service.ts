import {
  checkoutItemsSchema,
  ICreateOrderDTO,
  IOrder,
  IOrderItem,
} from '../interfaces/order.interface.js';
import { INotification } from '../interfaces/notification.interface.js';
import { OrderRepository } from '../repositories/order.repository.js';
import { AppError } from '../errors/app-error.js';

export class OrderService {
  constructor(private readonly orderRepository: OrderRepository) {}

  public async checkout(
    buyerId: number,
    dto: ICreateOrderDTO,
  ): Promise<IOrder> {
    if (!buyerId || buyerId <= 0) {
      throw AppError.unauthorized(
        'Usuário não autenticado para realizar a compra.',
      );
    }

    if (!Array.isArray(dto?.items) || dto.items.length === 0) {
      throw AppError.badRequest('O carrinho de compras está vazio.');
    }
    const items = checkoutItemsSchema.safeParse(dto.items);
    if (!items.success) {
      throw AppError.badRequest(
        'Confira os produtos e quantidades do carrinho.',
      );
    }

    return this.orderRepository.createOrder(buyerId, { items: items.data });
  }

  public async getBuyerOrders(buyerId: number): Promise<IOrder[]> {
    if (!buyerId) {
      throw AppError.unauthorized('Usuário não autenticado.');
    }
    return this.orderRepository.findOrdersByBuyer(buyerId);
  }

  public async getSellerSales(sellerId: number): Promise<IOrderItem[]> {
    if (!sellerId) {
      throw AppError.unauthorized('Usuário não autenticado.');
    }
    return this.orderRepository.findSalesBySeller(sellerId);
  }

  public async getSellerAnalytics(sellerId: number) {
    if (!sellerId) {
      throw AppError.unauthorized('Usuário não autenticado.');
    }
    return this.orderRepository.getSellerAnalytics(sellerId);
  }

  public async getNotifications(userId: number): Promise<INotification[]> {
    if (!userId) {
      throw AppError.unauthorized('Usuário não autenticado.');
    }
    return this.orderRepository.findNotifications(userId);
  }

  public async markAsRead(id: number, userId: number): Promise<boolean> {
    return this.orderRepository.markNotificationAsRead(id, userId);
  }

  public async markAllAsRead(userId: number): Promise<boolean> {
    return this.orderRepository.markAllNotificationsAsRead(userId);
  }

  public async refund(
    orderId: number,
    userId: number,
    reason?: string,
  ): Promise<IOrder> {
    const order = await this.orderRepository.findOrderById(orderId);
    if (!order) {
      throw AppError.notFound('Pedido não encontrado.');
    }
    if (order.buyer_id !== userId) {
      throw AppError.forbidden(
        'Você só pode solicitar reembolso dos seus próprios pedidos.',
      );
    }
    if (order.asaas_checkout_id) {
      throw AppError.conflict(
        'Solicite o reembolso ao suporte da loja para processamento pelo Asaas.',
      );
    }
    if (order.downloaded_at || order.items?.some((it) => it.downloaded_at)) {
      throw AppError.forbidden(
        'Reembolso não permitido: os arquivos 3D deste pedido já foram baixados e consumidos pelo comprador.',
      );
    }
    return this.orderRepository.refundOrder(
      orderId,
      reason || 'Solicitado pelo cliente',
    );
  }

  public async markDownloaded(
    orderId: number,
    userId: number,
    orderItemId?: number,
  ): Promise<void> {
    const order = await this.orderRepository.findOrderById(orderId);
    if (!order) {
      throw AppError.notFound('Pedido não encontrado.');
    }
    if (order.buyer_id !== userId) {
      throw AppError.forbidden(
        'Você não tem permissão para alterar este pedido.',
      );
    }
    await this.orderRepository.markOrderDownloaded(orderId, orderItemId);
  }
}
