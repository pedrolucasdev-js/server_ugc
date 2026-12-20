import { prisma } from '../lib/prisma.js';
import type { Prisma } from '@prisma/client';
import {
  ICreateCustomOrderDTO,
  ICustomOrder,
  IUpdateCustomOrderStatusDTO,
} from '../interfaces/custom-order.interface.js';

type PublicUserSelect = {
  user_id: true;
  username: true;
  avatar_url: true;
  email: true;
};
type CustomOrderWithUsers = Prisma.CustomOrderGetPayload<{
  include: {
    buyer: { select: PublicUserSelect };
    seller: { select: PublicUserSelect };
  };
}>;

export class CustomOrderRepository {
  public async create(
    buyerId: number,
    data: ICreateCustomOrderDTO,
  ): Promise<ICustomOrder> {
    const created = await prisma.customOrder.create({
      data: {
        buyer_id: buyerId,
        seller_id: data.seller_id,
        product_id: data.product_id || null,
        title: data.title,
        category: data.category || 'model_3d',
        description: data.description,
        budget: data.budget !== undefined ? data.budget : null,
        currency: data.currency || 'BRL',
        deadline_days: data.deadline_days || 7,
        reference_images: data.reference_images
          ? JSON.stringify(data.reference_images)
          : null,
        contact_method: data.contact_method || 'chat',
        contact_info: data.contact_info || null,
        status: 'pending',
      },
      include: {
        buyer: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            email: true,
          },
        },
        seller: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            email: true,
          },
        },
      },
    });

    return this.formatOrder(created);
  }

  public async findById(id: number): Promise<ICustomOrder | null> {
    const order = await prisma.customOrder.findUnique({
      where: { custom_order_id: id },
      include: {
        buyer: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            email: true,
          },
        },
        seller: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            email: true,
          },
        },
      },
    });

    return order ? this.formatOrder(order) : null;
  }

  public async listByBuyer(buyerId: number): Promise<ICustomOrder[]> {
    const list = await prisma.customOrder.findMany({
      where: { buyer_id: buyerId },
      orderBy: { created_at: 'desc' },
      include: {
        buyer: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            email: true,
          },
        },
        seller: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            email: true,
          },
        },
      },
    });
    return list.map((item) => this.formatOrder(item));
  }

  public async listBySeller(sellerId: number): Promise<ICustomOrder[]> {
    const list = await prisma.customOrder.findMany({
      where: { seller_id: sellerId },
      orderBy: { created_at: 'desc' },
      include: {
        buyer: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            email: true,
          },
        },
        seller: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            email: true,
          },
        },
      },
    });
    return list.map((item) => this.formatOrder(item));
  }

  public async updateStatus(
    id: number,
    data: IUpdateCustomOrderStatusDTO,
  ): Promise<ICustomOrder> {
    const updated = await prisma.customOrder.update({
      where: { custom_order_id: id },
      data: {
        status: data.status,
        seller_notes:
          data.seller_notes !== undefined ? data.seller_notes : undefined,
      },
      include: {
        buyer: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            email: true,
          },
        },
        seller: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            email: true,
          },
        },
      },
    });
    return this.formatOrder(updated);
  }

  private formatOrder(raw: CustomOrderWithUsers): ICustomOrder {
    let images: string[] = [];
    if (raw.reference_images) {
      try {
        images =
          typeof raw.reference_images === 'string'
            ? JSON.parse(raw.reference_images)
            : raw.reference_images;
      } catch {
        images = [];
      }
    }

    return {
      custom_order_id: raw.custom_order_id,
      buyer_id: raw.buyer_id,
      seller_id: raw.seller_id,
      product_id: raw.product_id,
      title: raw.title,
      category: raw.category,
      description: raw.description,
      budget:
        raw.budget !== null && raw.budget !== undefined
          ? Number(raw.budget)
          : null,
      currency: raw.currency || 'BRL',
      deadline_days: raw.deadline_days,
      reference_images: Array.isArray(images) ? images : [],
      contact_method: raw.contact_method,
      contact_info: raw.contact_info,
      status: raw.status as ICustomOrder['status'],
      seller_notes: raw.seller_notes,
      created_at: raw.created_at,
      updated_at: raw.updated_at,
      buyer: raw.buyer,
      seller: raw.seller,
    };
  }
}
