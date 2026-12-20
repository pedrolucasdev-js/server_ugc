import { AppError } from '../errors/app-error.js';
import { AsaasError, asaas, getAsaasApiKey } from '../lib/asaas.js';
import { prisma } from '../lib/prisma.js';
import { OrderRepository } from '../repositories/order.repository.js';

const pending = 'refund_pending';
type Payment = {
  id: string;
  value: number;
  status: string;
  billingType: string;
  checkoutSession?: string | null;
  externalReference?: string | null;
  refunds?: { status: string }[] | null;
};

export async function refundAsaasOrder(
  orderId: number,
  buyerId: number,
  reason: string,
) {
  const repository = new OrderRepository();
  const order = await repository.findOrderById(orderId);
  if (!order || order.buyer_id !== buyerId || !order.asaas_checkout_id) {
    throw AppError.notFound('Pedido Asaas não encontrado.');
  }
  if (order.status === 'refunded') return order;
  if (
    ![pending, 'completed'].includes(order.status) ||
    Number(order.total_price) <= 0
  ) {
    throw AppError.conflict(
      'Este pedido ainda não está elegível para estorno.',
    );
  }
  if (order.downloaded_at || order.items?.some((item) => item.downloaded_at)) {
    throw AppError.conflict(
      'O estorno automático está indisponível após o download. Entre em contato com o suporte da loja.',
    );
  }
  const key = getAsaasApiKey();
  if (!key || !process.env.ASAAS_WEBHOOK_TOKEN) {
    throw new AppError(
      'O serviço de estorno está indisponível. Tente novamente mais tarde.',
      503,
    );
  }
  const total = Math.round(Number(order.total_price) * 100);
  const response = await asaas<{ data: Payment[]; hasMore: boolean }>(
    '/payments?checkoutSession=' + encodeURIComponent(order.asaas_checkout_id),
    key,
  );
  const matches = response?.data?.filter(
    (payment) =>
      /^pay_[\w-]{1,100}$/.test(payment.id) &&
      (payment.checkoutSession === order.asaas_checkout_id ||
        (payment.checkoutSession == null &&
          payment.externalReference === order.transaction_code)) &&
      (!payment.externalReference ||
        payment.externalReference === order.transaction_code) &&
      Math.round(payment.value * 100) === total &&
      ['PIX', 'CREDIT_CARD'].includes(payment.billingType) &&
      [
        'CONFIRMED',
        'RECEIVED',
        'REFUNDED',
        'REFUND_REQUESTED',
        'REFUND_IN_PROGRESS',
      ].includes(payment.status),
  );
  const payment = matches?.[0];
  if (!payment || matches.length !== 1 || response.hasMore !== false) {
    throw AppError.conflict(
      'A cobrança precisa ser conferida pelo suporte da loja.',
    );
  }
  const where = {
    order_id: orderId,
    buyer_id: buyerId,
    asaas_checkout_id: order.asaas_checkout_id,
  };
  const refundable = {
    ...where,
    status: 'completed',
    downloaded_at: null,
    items: { none: { downloaded_at: { not: null } } },
  };
  if (payment.status === 'REFUNDED') {
    await prisma.order.updateMany({
      where: { ...where, status: { in: ['completed', pending] } },
      data: {
        status: 'refunded',
        refunded_at: new Date(),
        refund_reason: order.refund_reason ?? reason,
      },
    });
  } else if (
    ['REFUND_REQUESTED', 'REFUND_IN_PROGRESS'].includes(payment.status)
  ) {
    await prisma.order.updateMany({
      where: refundable,
      data: { status: pending, refund_reason: reason },
    });
  } else if (order.status === 'completed') {
    if (
      (payment.billingType === 'PIX' && payment.status !== 'RECEIVED') ||
      payment.refunds?.some((refund) => refund.status !== 'CANCELLED')
    ) {
      throw AppError.conflict(
        'A cobrança ainda não permite estorno integral automático.',
      );
    }
    const claim = await prisma.order.updateMany({
      where: refundable,
      data: { status: pending, refund_reason: reason },
    });
    if (!claim.count)
      throw AppError.conflict(
        'O pedido foi atualizado. Consulte o status em Meus Pedidos.',
      );
    try {
      const result = await asaas<Payment>(
        '/payments/' + encodeURIComponent(payment.id) + '/refund',
        key,
        {
          description: 'Reembolso solicitado na loja',
        },
      );
      if (result?.id === payment.id && result.status === 'REFUNDED') {
        await prisma.order.updateMany({
          where: { ...where, status: pending },
          data: { status: 'refunded', refunded_at: new Date() },
        });
      }
    } catch (error) {
      if (
        error instanceof AsaasError &&
        [400, 401, 403, 404, 422, 429].includes(error.providerStatus)
      ) {
        await prisma.order.updateMany({
          where: { ...where, status: pending },
          data: { status: 'completed', refund_reason: null },
        });
        throw AppError.conflict(
          'O Asaas recusou o estorno automático. Tente novamente ou fale com o suporte da loja.',
        );
      }
      // Se a resposta se perdeu, o webhook ou uma consulta confirma o estorno.
    }
  }
  const updated = await repository.findOrderById(orderId);
  if (!updated) throw AppError.notFound('Pedido não encontrado.');
  return updated;
}
