import { prisma } from '../lib/prisma.js';
import { asaas, AsaasError, getAsaasApiKey } from '../lib/asaas.js';
import { OrderRepository } from '../repositories/order.repository.js';

/**
 * Reserva de produtos durante o checkout Asaas.
 *
 * Ao gerar o checkout os produtos ficam "reservados" (somem da loja). Se o cliente
 * fechar a aba sem pagar, a reserva precisa voltar sozinha:
 *  - o checkout no Asaas expira em CHECKOUT_MINUTES;
 *  - uma rotina no servidor cancela os pedidos pendentes que passaram do prazo
 *    (não depende do webhook chegar) e devolve os produtos para a loja;
 *  - voltar do Asaas pelo "cancelar" ou gerar um checkout novo libera na hora.
 * Antes de liberar, o checkout é cancelado no Asaas para que ninguém pague um
 * pedido que já voltou para a loja.
 */

const DEFAULT_MINUTES = 30;
/** Folga depois da expiração no Asaas antes de liberar (pagamentos em processamento). */
const GRACE_MS = 5 * 60_000;
/** Se o Asaas não responder ao cancelamento por tanto tempo, libera mesmo assim. */
const GIVE_UP_MS = 24 * 60 * 60_000;
const SWEEP_EVERY_MS = 2 * 60_000;

/** Validade do checkout Asaas em minutos (o Asaas aceita de 10 a 1440). */
export function checkoutMinutes(env = process.env.ASAAS_CHECKOUT_MINUTES) {
  const value = Number(env);
  if (!Number.isInteger(value)) return DEFAULT_MINUTES;
  return Math.min(1440, Math.max(10, value));
}

export function reservationDeadline(now = new Date()) {
  return new Date(now.getTime() - checkoutMinutes() * 60_000 - GRACE_MS);
}

type CancelResult = 'cancelled' | 'paid' | 'retry';

/** Encerra o checkout no Asaas. "paid" quando o cliente já tinha pago. */
export async function cancelAsaasCheckout(
  checkoutId: string,
): Promise<CancelResult> {
  const key = getAsaasApiKey();
  if (!key) return 'retry';
  try {
    const checkout = await asaas<{ status?: string }>(
      `/checkouts/${encodeURIComponent(checkoutId)}/cancel`,
      key,
      {},
    );
    return checkout?.status === 'PAID' ? 'paid' : 'cancelled';
  } catch (error) {
    // 404: o checkout não existe mais no Asaas — nada para pagar.
    if (error instanceof AsaasError && error.providerStatus === 404)
      return 'cancelled';
    // 400: já pago, expirado ou cancelado. Não dá para saber qual; quem decide é o webhook
    // ou o prazo máximo (GIVE_UP_MS).
    return 'retry';
  }
}

type PendingOrder = {
  order_id: number;
  asaas_checkout_id: string | null;
  created_at: Date;
};

/**
 * Cancela um pedido Asaas pendente e devolve os produtos para a loja.
 * Retorna false quando ainda não foi possível confirmar com o Asaas.
 */
export async function releasePendingOrder(
  order: PendingOrder,
  now = new Date(),
  force = false,
): Promise<boolean> {
  const repository = new OrderRepository();
  if (order.asaas_checkout_id) {
    const result = await cancelAsaasCheckout(order.asaas_checkout_id);
    if (result === 'paid') {
      await repository.settleReservedOrder(order.order_id, 'completed');
      return true;
    }
    const tooOld = now.getTime() - order.created_at.getTime() > GIVE_UP_MS;
    if (result === 'retry' && !force && !tooOld) return false;
  }
  await repository.settleReservedOrder(order.order_id, 'cancelled');
  return true;
}

const pendingAsaasOrder = {
  status: 'pending',
  // Pedidos da Stripe expiram pela própria Stripe.
  stripe_session_id: null,
} as const;

/** Libera os pedidos Asaas pendentes que passaram do prazo de pagamento. */
export async function expireStaleCheckouts(now = new Date()) {
  const stale = await prisma.order.findMany({
    where: {
      ...pendingAsaasOrder,
      created_at: { lt: reservationDeadline(now) },
    },
    select: { order_id: true, asaas_checkout_id: true, created_at: true },
    orderBy: { created_at: 'asc' },
    take: 50,
  });
  let released = 0;
  for (const order of stale) {
    try {
      if (await releasePendingOrder(order, now)) released++;
    } catch (error) {
      console.error(
        `[checkout] Falha ao liberar o pedido ${order.order_id}:`,
        error,
      );
    }
  }
  return released;
}

/**
 * Cancela os pedidos pendentes do próprio comprador (todos ou só o informado).
 * Usado quando ele volta do Asaas sem pagar ou gera um checkout novo.
 */
export async function cancelBuyerPendingOrders(
  buyerId: number,
  options: { orderId?: number; productIds?: number[] } = {},
) {
  const orders = await prisma.order.findMany({
    where: {
      ...pendingAsaasOrder,
      buyer_id: buyerId,
      ...(options.orderId ? { order_id: options.orderId } : {}),
      ...(options.productIds
        ? { items: { some: { product_id: { in: options.productIds } } } }
        : {}),
    },
    select: { order_id: true, asaas_checkout_id: true, created_at: true },
  });
  for (const order of orders)
    await releasePendingOrder(order, new Date(), true);
  return orders.length;
}

let timer: NodeJS.Timeout | null = null;

export function startCheckoutExpiryJob(
  log: (message: string) => void = console.log,
) {
  if (timer || process.env.NODE_ENV === 'test') return;
  const run = () => {
    expireStaleCheckouts()
      .then(
        (released) =>
          released &&
          log(
            `[checkout] ${released} pedido(s) sem pagamento cancelado(s); produtos de volta à loja.`,
          ),
      )
      .catch((error) =>
        console.error('[checkout] Falha na rotina de expiração:', error),
      );
  };
  run();
  timer = setInterval(run, SWEEP_EVERY_MS);
  timer.unref();
}

export function stopCheckoutExpiryJob() {
  if (timer) clearInterval(timer);
  timer = null;
}
