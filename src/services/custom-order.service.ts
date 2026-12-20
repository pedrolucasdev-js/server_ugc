import { CustomOrderRepository } from '../repositories/custom-order.repository.js';
import {
  ICreateCustomOrderDTO,
  ICustomOrder,
  IUpdateCustomOrderStatusDTO,
} from '../interfaces/custom-order.interface.js';
import { AppError } from '../errors/app-error.js';
import { prisma } from '../lib/prisma.js';
import { requireCanMessage } from './follow.service.js';

export class CustomOrderService {
  constructor(private readonly customOrderRepository: CustomOrderRepository) {}

  public async create(
    buyerId: number,
    data: ICreateCustomOrderDTO,
  ): Promise<ICustomOrder> {
    const sellerId = Number(data.seller_id);
    if (!Number.isSafeInteger(sellerId) || sellerId <= 0) {
      throw AppError.badRequest('O vendedor (seller_id) é obrigatório.');
    }
    data.seller_id = sellerId;
    // Pedido personalizado é um contato direto: exige o mesmo vínculo aprovado do chat.
    await requireCanMessage(buyerId, sellerId);
    if (!data.title?.trim()) {
      throw AppError.badRequest(
        'O título do pedido personalizado é obrigatório.',
      );
    }
    if (!data.description?.trim()) {
      throw AppError.badRequest('A descrição do pedido é obrigatória.');
    }

    const order = await this.customOrderRepository.create(buyerId, data);

    // Cria notificação automática para o vendedor se a tabela de notificações existir
    try {
      await prisma.notification.create({
        data: {
          user_id: data.seller_id,
          title: 'Novo Pedido Personalizado UGC!',
          message: `Você recebeu uma proposta de pedido personalizado: "${data.title}" com orçamento de R$ ${data.budget || 0}.`,
          type: 'custom_order',
          order_id: null,
          is_read: false,
        },
      });
    } catch {
      /* a notificação é opcional: o pedido já foi criado */
    }

    return order;
  }

  public async getById(id: number): Promise<ICustomOrder> {
    const order = await this.customOrderRepository.findById(id);
    if (!order) {
      throw AppError.notFound('Pedido personalizado não encontrado.');
    }
    return order;
  }

  public async listByBuyer(buyerId: number): Promise<ICustomOrder[]> {
    return this.customOrderRepository.listByBuyer(buyerId);
  }

  public async listBySeller(sellerId: number): Promise<ICustomOrder[]> {
    return this.customOrderRepository.listBySeller(sellerId);
  }

  public async updateStatus(
    id: number,
    sellerId: number,
    data: IUpdateCustomOrderStatusDTO,
  ): Promise<ICustomOrder> {
    if (
      ![
        'pending',
        'accepted',
        'in_progress',
        'completed',
        'rejected',
        'cancelled',
      ].includes(data.status)
    ) {
      throw AppError.badRequest('Status inválido.');
    }
    const existing = await this.getById(id);
    if (existing.seller_id !== sellerId) {
      throw AppError.forbidden(
        'Você só pode alterar status de pedidos destinados a você.',
      );
    }

    const [payment] = await prisma.$queryRaw<{ payment_enabled: boolean }[]>`
      SELECT payment_enabled FROM custom_orders WHERE custom_order_id = ${id}
    `;
    if (payment?.payment_enabled)
      throw AppError.conflict('Atualize esta proposta pelo chat.');
    return this.customOrderRepository.updateStatus(id, data);
  }
}
