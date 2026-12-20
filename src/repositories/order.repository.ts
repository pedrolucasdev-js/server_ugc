import {
  allocateDiscount,
  evaluateCoupon,
} from '../services/coupon.service.js';
import crypto from 'node:crypto';
import { prisma } from '../lib/prisma.js';
import {
  ICreateOrderDTO,
  IOrder,
  IOrderItem,
} from '../interfaces/order.interface.js';
import { INotification } from '../interfaces/notification.interface.js';
import { AppError } from '../errors/app-error.js';
import { settingsRepository } from './settings.repository.js';
import type { Order, OrderItem, Product } from '@prisma/client';

type UserSummary = {
  user_id: number;
  username: string;
  avatar_url: string | null;
};
type OrderItemRecord = OrderItem & {
  product?: Product | null;
  seller?: UserSummary | null;
};
type OrderRecord = Order & {
  buyer?: (UserSummary & { email: string }) | null;
  items?: OrderItemRecord[];
};
type BestSeller = {
  productId: number;
  title: string;
  thumbnailUrl: string | null;
  assetType: string;
  price: number;
  totalQuantity: number;
  totalRevenue: number;
  totalRobux: number;
  orderCount: number;
  percentage: number;
};

type OrderPayment =
  | { asaasPending: true; expectedTotalCents?: number; couponCode?: string }
  | { stripePending: true; expectedTotalCents: number }
  | {
      stripeSessionId: string;
      stripePaymentIntentId?: string;
      totalCents: number;
      feeCents: number;
      unitPrices?: Map<number, number>;
    };

export class OrderRepository {
  public async createOrder(
    buyerId: number,
    dto: ICreateOrderDTO,
    payment?: OrderPayment,
  ): Promise<IOrder> {
    if (!dto.items || dto.items.length === 0) {
      throw AppError.badRequest('O pedido deve conter pelo menos um item.');
    }

    const buyer = await prisma.user.findUnique({
      where: { user_id: buyerId },
      select: { user_id: true, username: true, email: true },
    });

    if (!buyer) {
      throw AppError.notFound('Comprador não encontrado.');
    }

    const productIds = dto.items.map((i) => i.product_id);
    const pending = Boolean(
      payment && ('asaasPending' in payment || 'stripePending' in payment),
    );
    const dbProducts = await prisma.product.findMany({
      where: {
        item_id: { in: productIds },
        ...(!(payment && 'stripeSessionId' in payment)
          ? { status: 'published' }
          : {}),
      },
    });

    if (
      dbProducts.length === 0 ||
      dbProducts.length !== new Set(productIds).size
    ) {
      throw AppError.badRequest(
        'Nenhum produto válido encontrado para compra.',
      );
    }

    let subtotalCents = 0;
    let totalRobux = 0;

    const itemsToCreate: Array<{
      product_id: number;
      seller_id: number | null;
      quantity: number;
      price_at_purchase: number;
      robux_at_purchase: number;
      productTitle: string;
      lineCents: number;
    }> = [];

    for (const item of dto.items) {
      const prod = dbProducts.find((p) => p.item_id === item.product_id);
      if (!prod) continue;

      const qty = Math.max(1, item.quantity || 1);
      const unitCents =
        payment && 'stripeSessionId' in payment
          ? (payment.unitPrices?.get(prod.item_id) ??
            Math.round(Number(prod.price) * 100))
          : Math.round(Number(prod.price) * 100);
      const priceNum = unitCents / 100;
      if (!Number.isSafeInteger(unitCents) || unitCents < 0) {
        throw AppError.conflict('O produto possui um preço inválido.');
      }
      if (unitCents !== 0 && !payment) {
        throw AppError.conflict(
          'Use o checkout de pagamento para comprar produtos pagos.',
        );
      }
      const robuxNum = Number(prod.price);

      subtotalCents += unitCents * qty;
      totalRobux += robuxNum * qty;

      itemsToCreate.push({
        product_id: prod.item_id,
        seller_id: prod.creator_id,
        quantity: qty,
        price_at_purchase: priceNum,
        robux_at_purchase: robuxNum,
        productTitle: prod.title,
        lineCents: unitCents * qty,
      });
    }

    let feeCents = 0;
    let totalCents = subtotalCents;
    let coupon: {
      coupon: { coupon_id: number };
      discountCents: number;
    } | null = null;
    if (payment && 'stripeSessionId' in payment) {
      feeCents = payment.feeCents;
      totalCents = payment.totalCents;
    } else if (
      payment &&
      ('asaasPending' in payment || 'stripePending' in payment)
    ) {
      if (subtotalCents <= 0)
        throw AppError.conflict('Use a opção de concluir pedido grátis.');
      feeCents = await settingsRepository.getFixedFeeCents();
      totalCents += feeCents;
      if ('couponCode' in payment && payment.couponCode) {
        // O desconto sai do valor dos produtos (do vendedor); a taxa da plataforma não muda.
        coupon = await evaluateCoupon(
          payment.couponCode,
          buyerId,
          subtotalCents,
        );
        totalCents -= coupon.discountCents;
      }
      if (
        payment.expectedTotalCents !== undefined &&
        payment.expectedTotalCents !== totalCents
      ) {
        throw AppError.conflict(
          'O total do pedido mudou. Confira o valor atualizado antes de pagar.',
        );
      }
    }

    const transactionCode = `TX-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;

    const discountCents = coupon?.discountCents ?? 0;
    const itemDiscounts = allocateDiscount(
      itemsToCreate.map((item) => item.lineCents),
      discountCents,
    );

    const createdOrder = await prisma.$transaction(async (tx) => {
      if (coupon && payment && 'couponCode' in payment) {
        // Trava o cupom e confere os limites de uso de novo, evitando que dois
        // checkouts simultâneos passem do limite.
        await tx.$queryRaw`SELECT coupon_id FROM coupons WITH (UPDLOCK, HOLDLOCK) WHERE coupon_id = ${coupon.coupon.coupon_id}`;
        const again = await evaluateCoupon(
          payment.couponCode,
          buyerId,
          subtotalCents,
          tx,
        );
        if (again.discountCents !== discountCents) {
          throw AppError.conflict(
            'O desconto do cupom mudou. Confira o valor atualizado antes de pagar.',
          );
        }
      }

      const claimed = await tx.product.updateMany({
        where: { item_id: { in: productIds }, status: 'published' },
        data: { status: pending ? 'reserved' : 'sold' },
      });
      if (claimed.count !== productIds.length)
        throw AppError.conflict('Um ou mais itens estão indisponíveis.');

      const order = await tx.order.create({
        data: {
          buyer_id: buyerId,
          total_price: totalCents / 100,
          platform_fee: feeCents / 100,
          coupon_id: coupon?.coupon.coupon_id ?? null,
          discount_amount: discountCents / 100,
          total_robux: totalRobux,
          currency: 'BRL',
          status: pending ? 'pending' : 'completed',
          stripe_session_id:
            payment && 'stripeSessionId' in payment
              ? payment.stripeSessionId
              : undefined,
          stripe_payment_intent_id:
            payment && 'stripeSessionId' in payment
              ? payment.stripePaymentIntentId
              : undefined,
          transaction_code: transactionCode,
          items: {
            create: itemsToCreate.map((item, index) => ({
              product_id: item.product_id,
              seller_id: item.seller_id,
              quantity: item.quantity,
              price_at_purchase: item.price_at_purchase,
              robux_at_purchase: item.robux_at_purchase,
              discount_amount: (itemDiscounts[index] ?? 0) / 100,
            })),
          },
        },
        include: {
          items: {
            include: {
              product: true,
              seller: {
                select: { user_id: true, username: true, avatar_url: true },
              },
            },
          },
          buyer: {
            select: {
              user_id: true,
              username: true,
              email: true,
              avatar_url: true,
            },
          },
        },
      });

      if (pending)
        await tx.product.updateMany({
          where: { item_id: { in: productIds }, status: 'reserved' },
          data: { reserved_order_id: order.order_id },
        });

      for (const item of order.status === 'completed' ? itemsToCreate : []) {
        if (item.seller_id && item.seller_id !== buyerId) {
          await tx.notification.create({
            data: {
              user_id: item.seller_id,
              title: 'Nova Venda Realizada! 🎉',
              message: `O cliente @${buyer.username} comprou seu item "${item.productTitle}" (${item.quantity}x) por R$ ${(Number(item.price_at_purchase) * item.quantity).toFixed(2)}!`,
              type: 'sale',
              order_id: order.order_id,
              is_read: false,
            },
          });
        }
      }

      return order;
    });

    return this.mapToOrder(createdOrder);
  }

  public async settleReservedOrder(
    orderId: number,
    nextStatus: 'completed' | 'cancelled',
    paymentIntentId?: string,
  ) {
    await prisma.$transaction(async (tx) => {
      const changed = await tx.order.updateMany({
        where: { order_id: orderId, status: 'pending' },
        data: { status: nextStatus, stripe_payment_intent_id: paymentIntentId },
      });
      if (!changed.count) return;

      const items = await tx.orderItem.findMany({
        where: { order_id: orderId },
        select: {
          product_id: true,
          seller_id: true,
          order: { select: { buyer_id: true, transaction_code: true } },
        },
      });
      await tx.product.updateMany({
        where: {
          item_id: { in: items.map((item) => item.product_id) },
          OR: [
            { status: 'reserved', reserved_order_id: orderId },
            ...(nextStatus === 'completed'
              ? [{ status: 'published', reserved_order_id: null }]
              : []),
          ],
        },
        data: {
          status: nextStatus === 'completed' ? 'sold' : 'published',
          reserved_order_id: null,
        },
      });
      if (nextStatus !== 'completed') return;
      for (const sellerId of new Set(items.map((item) => item.seller_id))) {
        const order = items[0]?.order;
        if (sellerId && order && sellerId !== order.buyer_id) {
          await tx.notification.create({
            data: {
              user_id: sellerId,
              order_id: orderId,
              type: 'sale',
              title: 'Venda confirmada',
              message:
                'Pagamento confirmado para o pedido ' +
                order.transaction_code +
                '.',
            },
          });
        }
      }
    });
    return this.findOrderById(orderId);
  }

  /**
   * Pagamento confirmado para um pedido que já tinha sido cancelado por falta de pagamento
   * (ex.: o cliente pagou no último instante). Se os produtos ainda estão na loja, o pedido
   * volta a valer; se outro cliente já os reservou, o master é avisado para reembolsar.
   */
  public async recoverLatePayment(
    orderId: number,
  ): Promise<'completed' | 'needs_refund' | 'ignored'> {
    const unavailable = new Error('late-payment-items-unavailable');
    let code = '';
    try {
      return await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUnique({
          where: { order_id: orderId },
          select: {
            status: true,
            transaction_code: true,
            buyer_id: true,
            items: { select: { product_id: true, seller_id: true } },
          },
        });
        if (!order || order.status !== 'cancelled') return 'ignored' as const;
        code = order.transaction_code;
        const productIds = order.items.map((item) => item.product_id);
        const claimed = await tx.product.updateMany({
          where: {
            item_id: { in: productIds },
            status: 'published',
            reserved_order_id: null,
          },
          data: { status: 'sold' },
        });
        // Algum item já foi reservado/vendido para outro cliente: desfaz tudo.
        if (claimed.count !== productIds.length) throw unavailable;
        await tx.order.update({
          where: { order_id: orderId },
          data: { status: 'completed' },
        });
        for (const sellerId of new Set(
          order.items.map((item) => item.seller_id),
        )) {
          if (sellerId && sellerId !== order.buyer_id) {
            await tx.notification.create({
              data: {
                user_id: sellerId,
                order_id: orderId,
                type: 'sale',
                title: 'Venda confirmada',
                message:
                  'Pagamento confirmado para o pedido ' +
                  order.transaction_code +
                  '.',
              },
            });
          }
        }
        return 'completed' as const;
      });
    } catch (error) {
      if (error !== unavailable) throw error;
    }
    const masters = await prisma.user.findMany({
      where: {
        status: 'active',
        OR: [{ role: 'admin' }, { masterrole: true }],
      },
      select: { user_id: true },
    });
    await prisma.notification.createMany({
      data: masters.map((master) => ({
        user_id: master.user_id,
        order_id: orderId,
        type: 'system',
        title: 'Pagamento em pedido cancelado',
        message:
          'O pedido ' +
          code +
          ' foi pago depois de expirar e os itens já não estão disponíveis. Faça o reembolso pelo Asaas.',
      })),
    });
    return 'needs_refund';
  }

  public async findOrdersByBuyer(buyerId: number): Promise<IOrder[]> {
    const orders = await prisma.order.findMany({
      where: { buyer_id: buyerId },
      orderBy: { created_at: 'desc' },
      include: {
        items: {
          include: {
            product: true,
            seller: {
              select: { user_id: true, username: true, avatar_url: true },
            },
          },
        },
        buyer: {
          select: {
            user_id: true,
            username: true,
            email: true,
            avatar_url: true,
          },
        },
      },
    });

    return orders.map((o) => this.mapToOrder(o));
  }

  public async findOrderById(orderId: number): Promise<IOrder | null> {
    const order = await prisma.order.findUnique({
      where: { order_id: orderId },
      include: {
        items: {
          include: {
            product: true,
            seller: {
              select: { user_id: true, username: true, avatar_url: true },
            },
          },
        },
        buyer: {
          select: {
            user_id: true,
            username: true,
            email: true,
            avatar_url: true,
          },
        },
      },
    });

    return order ? this.mapToOrder(order) : null;
  }

  public async findOrderByStripeSession(
    sessionId: string,
  ): Promise<IOrder | null> {
    const order = await prisma.order.findFirst({
      where: { stripe_session_id: sessionId },
      include: {
        items: {
          include: {
            product: true,
            seller: {
              select: { user_id: true, username: true, avatar_url: true },
            },
          },
        },
        buyer: {
          select: {
            user_id: true,
            username: true,
            email: true,
            avatar_url: true,
          },
        },
      },
    });

    return order ? this.mapToOrder(order) : null;
  }

  public async findOrderByPaymentIntent(
    paymentIntentId: string,
  ): Promise<IOrder | null> {
    const order = await prisma.order.findFirst({
      where: { stripe_payment_intent_id: paymentIntentId },
      include: {
        items: {
          include: {
            product: true,
            seller: {
              select: { user_id: true, username: true, avatar_url: true },
            },
          },
        },
        buyer: {
          select: {
            user_id: true,
            username: true,
            email: true,
            avatar_url: true,
          },
        },
      },
    });

    return order ? this.mapToOrder(order) : null;
  }

  public async refundOrder(orderId: number, reason?: string): Promise<IOrder> {
    const order = await prisma.order.update({
      where: { order_id: orderId },
      data: {
        status: 'refunded',
        refund_reason: reason || 'Reembolso solicitado',
        refunded_at: new Date(),
      },
      include: {
        items: {
          include: {
            product: true,
            seller: {
              select: { user_id: true, username: true, avatar_url: true },
            },
          },
        },
        buyer: {
          select: {
            user_id: true,
            username: true,
            email: true,
            avatar_url: true,
          },
        },
      },
    });

    return this.mapToOrder(order);
  }

  public async findSalesBySeller(sellerId: number): Promise<IOrderItem[]> {
    const items = await prisma.orderItem.findMany({
      where: {
        seller_id: sellerId,
        order: {
          status: {
            in: ['completed', 'refunded', 'refund_pending', 'payment_disputed'],
          },
        },
      },
      orderBy: { created_at: 'desc' },
      include: {
        product: true,
        order: {
          select: {
            order_id: true,
            transaction_code: true,
            status: true,
            buyer: {
              select: { user_id: true, username: true, avatar_url: true },
            },
          },
        },
      },
    });

    return items.map((item) => ({
      ...this.mapToOrderItem(item),
      order: item.order,
    }));
  }

  public async getSellerAnalytics(sellerId: number) {
    const items = await prisma.orderItem.findMany({
      where: { seller_id: sellerId, order: { status: 'completed' } },
      orderBy: { created_at: 'desc' },
      include: {
        product: true,
        order: {
          include: {
            buyer: {
              select: {
                user_id: true,
                username: true,
                email: true,
                avatar_url: true,
              },
            },
          },
        },
      },
    });

    const mappedItems = items.map((i) => this.mapToOrderItem(i));
    const totalOrders = new Set(mappedItems.map((it) => it.order_id)).size;
    const totalItems = mappedItems.reduce(
      (acc, it) => acc + (it.quantity || 1),
      0,
    );
    // Receita do vendedor já descontando a parte dele nos cupons.
    const netRevenue = (it: IOrderItem) =>
      (it.price_at_purchase || 0) * (it.quantity || 1) -
      (it.discount_amount || 0);
    const totalRevenue = mappedItems.reduce(
      (acc, it) => acc + netRevenue(it),
      0,
    );
    const totalRobux = mappedItems.reduce(
      (acc, it) => acc + (it.robux_at_purchase || 0) * (it.quantity || 1),
      0,
    );
    const averageTicket = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    const productMap = new Map<number, BestSeller>();
    for (const it of mappedItems) {
      const pid = it.product_id;
      const existing = productMap.get(pid);
      const qty = it.quantity || 1;
      const rev = netRevenue(it);
      const rbx = (it.robux_at_purchase || 0) * qty;

      if (existing) {
        existing.totalQuantity += qty;
        existing.totalRevenue += rev;
        existing.totalRobux += rbx;
        existing.orderCount += 1;
      } else {
        productMap.set(pid, {
          productId: pid,
          title: it.product?.title || `Item #${pid}`,
          thumbnailUrl:
            it.product?.thumbnail_url || it.product?.image_front_url || null,
          assetType: it.product?.asset_type || 'other',
          price: it.product?.price || it.price_at_purchase,
          totalQuantity: qty,
          totalRevenue: rev,
          totalRobux: rbx,
          orderCount: 1,
          percentage: 0,
        });
      }
    }

    const bestSellers = Array.from(productMap.values()).sort(
      (a, b) => b.totalQuantity - a.totalQuantity,
    );
    bestSellers.forEach((item) => {
      item.percentage =
        totalItems > 0
          ? Math.round((item.totalQuantity / totalItems) * 100)
          : 0;
    });

    const dateMap = new Map<
      string,
      {
        date: string;
        revenue: number;
        robux: number;
        orders: number;
        items: number;
      }
    >();
    for (const it of mappedItems) {
      const d = new Date(it.created_at);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate(),
      ).padStart(2, '0')}`;
      const existing = dateMap.get(key) || {
        date: key,
        revenue: 0,
        robux: 0,
        orders: 0,
        items: 0,
      };
      existing.revenue += netRevenue(it);
      existing.robux += (it.robux_at_purchase || 0) * (it.quantity || 1);
      existing.items += it.quantity || 1;
      existing.orders += 1;
      dateMap.set(key, existing);
    }
    const salesByDate = Array.from(dateMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    const categoryMap = new Map<
      string,
      { category: string; count: number; revenue: number }
    >();
    for (const it of mappedItems) {
      const cat = it.product?.asset_type || 'other';
      const existing = categoryMap.get(cat) || {
        category: cat,
        count: 0,
        revenue: 0,
      };
      existing.count += it.quantity || 1;
      existing.revenue += netRevenue(it);
      categoryMap.set(cat, existing);
    }
    const salesByCategory = Array.from(categoryMap.values()).sort(
      (a, b) => b.count - a.count,
    );

    return {
      totalOrders,
      totalItems,
      totalRevenue,
      totalRobux,
      averageTicket,
      bestSellers,
      salesByDate,
      salesByCategory,
      recentSales: mappedItems.slice(0, 10),
    };
  }

  public async findNotifications(userId: number): Promise<INotification[]> {
    const notifs = await prisma.notification.findMany({
      where: { user_id: userId },
      orderBy: { created_at: 'desc' },
      take: 50,
    });

    return notifs.map((n) => ({
      notification_id: n.notification_id,
      user_id: n.user_id,
      title: n.title,
      message: n.message,
      type: n.type,
      is_read: n.is_read,
      order_id: n.order_id,
      created_at: n.created_at,
    }));
  }

  public async markNotificationAsRead(
    id: number,
    userId: number,
  ): Promise<boolean> {
    await prisma.notification.updateMany({
      where: { notification_id: id, user_id: userId },
      data: { is_read: true },
    });
    return true;
  }

  public async markAllNotificationsAsRead(userId: number): Promise<boolean> {
    await prisma.notification.updateMany({
      where: { user_id: userId, is_read: false },
      data: { is_read: true },
    });
    return true;
  }

  private mapToOrder(order: OrderRecord): IOrder {
    return {
      order_id: order.order_id,
      buyer_id: order.buyer_id,
      total_price: Number(order.total_price),
      currency: order.currency,
      total_robux: order.total_robux,
      status: order.status,
      transaction_code: order.transaction_code,
      stripe_session_id: order.stripe_session_id || null,
      asaas_checkout_id: order.asaas_checkout_id || null,
      stripe_payment_intent_id: order.stripe_payment_intent_id || null,
      platform_fee: order.platform_fee ? Number(order.platform_fee) : 0,
      coupon_id: order.coupon_id ?? null,
      discount_amount: order.discount_amount
        ? Number(order.discount_amount)
        : 0,
      refund_reason: order.refund_reason || null,
      refunded_at: order.refunded_at || null,
      downloaded_at: order.downloaded_at || null,
      created_at: order.created_at,
      updated_at: order.updated_at,
      buyer: order.buyer,
      items: order.items ? order.items.map((i) => this.mapToOrderItem(i)) : [],
    };
  }

  public async markOrderDownloaded(
    orderId: number,
    orderItemId?: number,
  ): Promise<void> {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const order = await tx.order.updateMany({
        where: { order_id: orderId, status: 'completed' },
        data: { downloaded_at: now },
      });
      if (!order.count)
        throw AppError.conflict(
          'O pagamento deste pedido ainda não está confirmado.',
        );
      const items = await tx.orderItem.updateMany({
        where: { order_id: orderId, order_item_id: orderItemId },
        data: { downloaded_at: now },
      });
      if (!items.count)
        throw AppError.notFound('O item não pertence a este pedido.');
    });
  }

  private mapToOrderItem(item: OrderItemRecord): IOrderItem {
    return {
      order_item_id: item.order_item_id,
      order_id: item.order_id,
      product_id: item.product_id,
      seller_id: item.seller_id,
      quantity: item.quantity,
      price_at_purchase: Number(item.price_at_purchase),
      robux_at_purchase: item.robux_at_purchase,
      discount_amount: item.discount_amount ? Number(item.discount_amount) : 0,
      downloaded_at: item.downloaded_at || null,
      created_at: item.created_at,
      product: item.product
        ? {
            item_id: item.product.item_id,
            title: item.product.title,
            thumbnail_url: item.product.thumbnail_url,
            image_front_url: item.product.image_front_url,
            model_3d_url: item.product.model_3d_url,
            model_3d_filename: item.product.model_3d_filename,
            model_3d_format: item.product.model_3d_format,
            model_3d_filesize: item.product.model_3d_filesize,
            roblox_asset_id: item.product.roblox_asset_id,
            asset_type: item.product.asset_type,
            price: Number(item.product.price),
          }
        : null,
      seller: item.seller || null,
    };
  }
}
