import { randomUUID } from 'node:crypto';
import { envConfig } from '../config/env.config.js';
import { AppError } from '../errors/app-error.js';
import { AsaasError, asaas, decryptKey, getAsaasApiKey } from '../lib/asaas.js';
import { prisma } from '../lib/prisma.js';
import { asaasSellerAccounts } from '../repositories/asaas-seller-account.repository.js';
import { getStripe } from '../lib/stripe.js';
import {
  approveProposalDelivery,
  stageAmount,
} from './proposal-payment.service.js';
import { settingsRepository } from '../repositories/settings.repository.js';

type PaymentStage = 'deposit' | 'balance';
type Proposal = {
  status: string;
  seller_id: number;
  title: string;
  budget: unknown;
  currency: string;
  deposit_session_id: string | null;
  balance_session_id: string | null;
  platform_fee_cents: number | null;
};

/**
 * Valor cobrado do cliente em cada etapa. A taxa fixa da plataforma (a mesma da loja)
 * entra uma única vez, no sinal, e fica com a plataforma.
 */
export function chargeAmount(
  order: { budget: unknown; platform_fee_cents: number | null },
  stage: PaymentStage,
) {
  return (
    stageAmount(order.budget, stage) +
    (stage === 'deposit' ? (order.platform_fee_cents ?? 0) : 0)
  );
}

/** Propostas antigas (sem taxa gravada) seguem o modelo anterior: 2,5% retidos do vendedor. */
const LEGACY_COMMISSION = 0.025;

type Transfer = { id?: string; status?: string; externalReference?: string };
export type AsaasProposalEvent = {
  event?: string;
  checkout?: { id?: string; status?: string };
  payment?: { checkoutSession?: string; value?: number; status?: string };
  transfer?: Transfer;
};

function checkoutConfig() {
  const key = getAsaasApiKey();
  const webhook = URL.parse(process.env.ASAAS_WEBHOOK_URL?.trim() || '');
  const client = URL.parse(
    process.env.ASAAS_CHECKOUT_CLIENT_URL?.trim() || envConfig.clientUrl,
  );
  if (
    !key ||
    !process.env.ASAAS_WEBHOOK_TOKEN ||
    webhook?.protocol !== 'https:' ||
    webhook.pathname !== '/api/asaas/webhook' ||
    client?.protocol !== 'https:'
  ) {
    throw new AppError(
      'O checkout do chat precisa da configuração do Asaas da plataforma.',
      503,
    );
  }
  return { key, client };
}

const paidStatuses = ['CONFIRMED', 'RECEIVED'];

/** Status em que o sinal da proposta já foi pago: a partir daqui ela não pode ser excluída. */
export const DEPOSIT_PAID_STATUSES = [
  'in_progress',
  'delivered',
  'balance_paid',
  'release_pending',
  'completed',
];

/**
 * Proposta excluída (cancelled) cujo sinal foi pago depois da exclusão volta para "sinal pago":
 * o pagamento nunca fica sem pedido vinculado.
 */
function depositPayableStatus(stage: PaymentStage, before: string) {
  return stage === 'deposit' ? { in: [before, 'cancelled'] } : before;
}

/**
 * Consulta no Asaas o sinal de uma proposta pendente com cobrança aberta.
 * Se já foi pago, registra a etapa e retorna true.
 */
export async function syncAsaasDepositPayment(id: number): Promise<boolean> {
  const order = await prisma.customOrder.findFirst({
    where: { custom_order_id: id, payment_enabled: true, status: 'pending' },
    select: {
      budget: true,
      deposit_session_id: true,
      platform_fee_cents: true,
    },
  });
  const session = order?.deposit_session_id;
  if (!order || !session?.startsWith('asaas:')) return false;
  const key = getAsaasApiKey();
  if (!key)
    throw new AppError(
      'O Asaas da plataforma está indisponível para consultar o sinal.',
      503,
    );
  if (!(await proposalPayment(key, session, chargeAmount(order, 'deposit'))))
    return false;
  await prisma.customOrder.updateMany({
    where: {
      custom_order_id: id,
      deposit_session_id: session,
      status: 'pending',
    },
    data: { status: 'in_progress' },
  });
  return true;
}

function paymentStep(stage: PaymentStage) {
  return stage === 'deposit'
    ? ({
        field: 'deposit_session_id',
        before: 'pending',
        after: 'in_progress',
      } as const)
    : ({
        field: 'balance_session_id',
        before: 'delivered',
        after: 'balance_paid',
      } as const);
}

function checkoutLink(id: string) {
  const origin =
    process.env.ASAAS_ENV === 'sandbox'
      ? 'https://sandbox.asaas.com'
      : 'https://www.asaas.com';
  return origin + '/checkoutSession/show?id=' + encodeURIComponent(id);
}

export async function createAsaasProposalCheckout(
  id: number,
  buyerId: number,
  stage: PaymentStage,
) {
  const { key, client } = checkoutConfig();
  const deposit = stage === 'deposit';
  const step = paymentStep(stage);
  return prisma.$transaction(
    async (tx) => {
      const [order] = await tx.$queryRaw<Proposal[]>`
      SELECT status, seller_id, title, budget, currency, deposit_session_id, balance_session_id, platform_fee_cents
      FROM custom_orders WITH (UPDLOCK, HOLDLOCK)
      WHERE custom_order_id = ${id} AND payment_enabled = 1 AND buyer_id = ${buyerId}
    `;
      if (!order) throw AppError.notFound('Proposta não encontrada.');
      if (order.status !== step.before) {
        throw AppError.conflict(
          'Esta etapa ainda não está disponível ou já foi paga.',
        );
      }
      const previous = deposit
        ? order.deposit_session_id
        : order.balance_session_id;
      const returnUrl = new URL('/client/vendedor/' + order.seller_id, client);
      returnUrl.searchParams.set('chat', '1');
      if (previous?.startsWith('asaas:')) {
        const payment = await proposalPayment(
          key,
          previous,
          chargeAmount(order, stage),
        );
        if (payment) {
          await tx.customOrder.update({
            where: { custom_order_id: id },
            data: { status: step.after },
            select: { custom_order_id: true },
          });
          return { url: returnUrl.href };
        }
        return { url: checkoutLink(previous.slice(6)) };
      }
      if (previous) {
        // Close an earlier Stripe session before issuing a second link for the same installment.
        const sessions = getStripe().checkout.sessions;
        const stored = await sessions.retrieve(previous);
        const session =
          stored.status === 'open' ? await sessions.expire(previous) : stored;
        if (session.payment_status === 'paid') {
          returnUrl.searchParams.set('proposal_session', previous);
          return { url: returnUrl.href };
        }
        if (session.status !== 'expired')
          throw AppError.conflict(
            'O pagamento anterior ainda está em confirmação.',
          );
      }
      // A taxa é fixada quando o sinal é gerado; mudanças posteriores no painel não afetam a proposta.
      const feeCents = deposit
        ? await settingsRepository.getFixedFeeCents()
        : order.platform_fee_cents;
      const amount = stageAmount(order.budget, stage);
      if (
        !Number.isSafeInteger(amount) ||
        amount < 50 ||
        order.currency.trim() !== 'BRL'
      ) {
        throw AppError.badRequest('Valor inválido para pagamento da proposta.');
      }
      const account = await asaasSellerAccounts(tx).findUnique({
        where: { user_id: order.seller_id },
      });
      if (!account?.wallet_id || !account.encrypted_key) {
        throw AppError.conflict(
          'O vendedor precisa concluir o cadastro no Asaas para receber pagamentos.',
        );
      }
      const status = await asaas<{ general: string }>(
        '/myAccount/status',
        decryptKey(account.encrypted_key),
      );
      if (status.general !== 'APPROVED')
        throw AppError.conflict(
          'A conta Asaas do vendedor ainda está em verificação.',
        );

      const successUrl = new URL(returnUrl);
      successUrl.searchParams.set('asaas_proposal', String(id));
      successUrl.searchParams.set('asaas_stage', stage);
      const checkout = await asaas<{ id: string }>('/checkouts', key, {
        billingTypes: ['PIX', 'CREDIT_CARD'],
        chargeTypes: ['DETACHED'],
        callback: {
          successUrl: successUrl.href,
          cancelUrl: returnUrl.href,
          expiredUrl: returnUrl.href,
        },
        externalReference: `chat-proposal-${id}-${stage}`,
        items: [
          {
            name: (deposit ? 'Sinal: ' : 'Saldo: ') + order.title,
            quantity: 1,
            value: amount / 100,
          },
          ...(deposit && feeCents
            ? [
                {
                  name: 'Taxa da plataforma',
                  quantity: 1,
                  value: feeCents / 100,
                },
              ]
            : []),
        ],
        // Saldo: vai direto ao vendedor. Sem taxa gravada é proposta antiga, que ainda retém 2,5%.
        ...(!deposit
          ? {
              splits: [
                {
                  walletId: account.wallet_id,
                  percentageValue:
                    feeCents == null ? 100 - LEGACY_COMMISSION * 100 : 100,
                },
              ],
            }
          : {}),
      });
      if (!checkout?.id || !/^[\w-]{1,100}$/.test(checkout.id)) {
        throw new AppError('O Asaas não retornou um checkout válido.', 502);
      }
      await tx.customOrder.update({
        where: { custom_order_id: id },
        data: deposit
          ? {
              deposit_session_id: 'asaas:' + checkout.id,
              platform_fee_cents: feeCents ?? 0,
            }
          : { balance_session_id: 'asaas:' + checkout.id },
        select: { custom_order_id: true },
      });
      return { url: checkoutLink(checkout.id) };
    },
    { timeout: 50_000 },
  );
}

export async function verifyAsaasProposalPayment(
  id: number,
  buyerId: number,
  stage: PaymentStage,
) {
  const step = paymentStep(stage);
  const order = await prisma.customOrder.findFirst({
    where: { custom_order_id: id, buyer_id: buyerId, payment_enabled: true },
    select: {
      status: true,
      budget: true,
      deposit_session_id: true,
      balance_session_id: true,
      platform_fee_cents: true,
    },
  });
  if (!order) throw AppError.notFound('Proposta não encontrada.');
  const session = order[step.field];
  if (!session?.startsWith('asaas:'))
    throw AppError.conflict('Ainda não há uma cobrança Asaas nesta etapa.');
  const key = getAsaasApiKey();
  if (!key)
    throw new AppError(
      'O Asaas da plataforma está indisponível para consulta.',
      503,
    );
  if (!(await proposalPayment(key, session, chargeAmount(order, stage)))) {
    throw AppError.conflict('O Asaas ainda não confirmou este pagamento.');
  }
  const result = await prisma.customOrder.updateMany({
    where: {
      custom_order_id: id,
      buyer_id: buyerId,
      [step.field]: session,
      status: depositPayableStatus(stage, step.before),
    },
    data: { status: step.after },
  });
  if (!result.count) {
    const linked = await prisma.customOrder.findFirst({
      where: {
        custom_order_id: id,
        buyer_id: buyerId,
        [step.field]: session,
        status: { not: step.before },
      },
      select: { custom_order_id: true },
    });
    if (!linked)
      throw AppError.conflict(
        'A cobrança mudou. Atualize a proposta e confira o status.',
      );
  }
  if (stage === 'balance') await releaseDepositSafely(id);
}

export async function handleAsaasProposalEvent(
  event: AsaasProposalEvent,
): Promise<boolean> {
  const reference = event.transfer?.externalReference;
  if (
    typeof reference === 'string' &&
    /^chat-release-[\da-f-]{36}$/.test(reference)
  ) {
    if (event.event === 'TRANSFER_DONE')
      await recordTransfer(reference, 'DONE');
    if (
      event.event === 'TRANSFER_FAILED' ||
      event.event === 'TRANSFER_CANCELLED'
    ) {
      await recordTransfer(reference, 'FAILED');
    }
    return true;
  }

  const checkoutPaid =
    event.event === 'CHECKOUT_PAID' && event.checkout?.status === 'PAID';
  const paymentPaid =
    (event.event === 'PAYMENT_CONFIRMED' ||
      event.event === 'PAYMENT_RECEIVED') &&
    paidStatuses.includes(event.payment?.status ?? '');
  const closed =
    event.event === 'CHECKOUT_EXPIRED' || event.event === 'CHECKOUT_CANCELED';
  if (!checkoutPaid && !paymentPaid && !closed) return false;
  const checkoutId = event.checkout?.id ?? event.payment?.checkoutSession;
  if (typeof checkoutId !== 'string' || !/^[\w-]{1,100}$/.test(checkoutId))
    return false;
  const session = 'asaas:' + checkoutId;
  const proposal = await prisma.customOrder.findFirst({
    where: {
      payment_enabled: true,
      OR: [{ deposit_session_id: session }, { balance_session_id: session }],
    },
    select: {
      custom_order_id: true,
      deposit_session_id: true,
      budget: true,
      status: true,
      platform_fee_cents: true,
    },
  });
  if (!proposal) return false;
  const stage = proposal.deposit_session_id === session ? 'deposit' : 'balance';
  const { field, before, after } = paymentStep(stage);
  const where = {
    custom_order_id: proposal.custom_order_id,
    [field]: session,
    status: before,
  };
  const matchesAmount =
    typeof event.payment?.value === 'number' &&
    Math.round(event.payment.value * 100) === chargeAmount(proposal, stage);
  if (checkoutPaid || (paymentPaid && matchesAmount)) {
    const updated = await prisma.customOrder.updateMany({
      where: { ...where, status: depositPayableStatus(stage, before) },
      data: { status: after },
    });
    // Saldo pago (ou sinal liquidado depois do saldo, no cartão): repassa o sinal retido ao vendedor.
    if (
      (stage === 'balance' && updated.count) ||
      proposal.status === 'balance_paid'
    ) {
      await releaseDepositSafely(proposal.custom_order_id);
    }
  } else if (closed) {
    await prisma.customOrder.updateMany({ where, data: { [field]: null } });
  }
  return true;
}

async function recordTransfer(reference: string, status: string | undefined) {
  const where = {
    asaas_transfer_reference: reference,
    status: 'release_pending',
  };
  if (status === 'DONE') {
    await prisma.customOrder.updateMany({
      where,
      data: { status: 'completed' },
    });
  } else if (status === 'FAILED' || status === 'CANCELLED') {
    await prisma.customOrder.updateMany({
      where,
      data: { status: 'balance_paid', asaas_transfer_reference: null },
    });
  }
}

async function proposalPayment(key: string, session: string, amount: number) {
  const result = await asaas<{
    data: { status: string; value: number; netValue: number }[];
  }>('/payments?checkoutSession=' + encodeURIComponent(session.slice(6)), key);
  return result?.data?.find(
    (payment) =>
      paidStatuses.includes(payment.status) &&
      Math.round(payment.value * 100) === amount,
  );
}

type ReleaseStatus = 'completed' | 'release_pending' | 'balance_paid';

/**
 * Repassa ao vendedor o sinal que ficou retido na conta da plataforma.
 * Só roda depois que o saldo final foi pago; o saldo já chega ao vendedor pelo split do checkout.
 * Retorna 'balance_paid' quando o sinal ainda não foi liquidado pelo Asaas (ex.: cartão em D+30).
 */
export async function releaseProposalDeposit(
  id: number,
): Promise<ReleaseStatus> {
  const order = await prisma.customOrder.findFirst({
    where: { custom_order_id: id, payment_enabled: true },
  });
  if (!order) throw AppError.notFound('Proposta não encontrada.');
  if (order.status === 'completed' || order.status === 'release_pending')
    return order.status;
  if (
    order.status !== 'balance_paid' ||
    !order.deposit_session_id?.startsWith('asaas:') ||
    !order.balance_session_id?.startsWith('asaas:')
  ) {
    throw AppError.conflict(
      'O sinal só é repassado depois da entrega e do pagamento final.',
    );
  }
  const { key } = checkoutConfig();
  const [deposit, balance, account] = await Promise.all([
    proposalPayment(
      key,
      order.deposit_session_id,
      chargeAmount(order, 'deposit'),
    ),
    proposalPayment(
      key,
      order.balance_session_id,
      chargeAmount(order, 'balance'),
    ),
    asaasSellerAccounts().findUnique({ where: { user_id: order.seller_id } }),
  ]);
  if (!balance)
    throw AppError.conflict('O Asaas ainda não confirmou o pagamento final.');
  // O valor precisa estar liquidado no saldo da plataforma para ser transferido.
  if (deposit?.status !== 'RECEIVED') return 'balance_paid';
  const cents = Math.round(deposit.netValue * 100);
  // Mesma regra da loja: o vendedor fica com a parte do sinal (sem a taxa) do valor líquido do Asaas.
  const payout =
    order.platform_fee_cents == null
      ? cents - Math.round(cents * LEGACY_COMMISSION)
      : Math.round(
          (cents * stageAmount(order.budget, 'deposit')) /
            chargeAmount(order, 'deposit'),
        );
  if (!account?.wallet_id || !Number.isSafeInteger(payout) || payout <= 0) {
    throw AppError.conflict(
      'O sinal precisa ser conferido pela plataforma antes do repasse.',
    );
  }

  // Grava a reserva antes de chamar o Asaas para que um timeout não gere transferência duplicada.
  const reference = 'chat-release-' + randomUUID();
  const claim = await prisma.customOrder.updateMany({
    where: {
      custom_order_id: id,
      status: 'balance_paid',
      deposit_session_id: order.deposit_session_id,
      balance_session_id: order.balance_session_id,
    },
    data: { status: 'release_pending', asaas_transfer_reference: reference },
  });
  if (!claim.count) return 'release_pending';

  let transfer: Transfer;
  try {
    transfer = await asaas<Transfer>('/transfers/', key, {
      value: payout / 100,
      walletId: account.wallet_id,
      externalReference: reference,
    });
  } catch (error) {
    if (
      error instanceof AsaasError &&
      [400, 401, 403, 422, 429].includes(error.providerStatus)
    ) {
      await recordTransfer(reference, 'FAILED');
      throw error;
    }
    return 'release_pending';
  }
  await recordTransfer(reference, transfer?.status);
  if (transfer?.status === 'FAILED' || transfer?.status === 'CANCELLED') {
    throw AppError.conflict(
      'O Asaas recusou o repasse do sinal. Tente novamente.',
    );
  }
  return transfer?.status === 'DONE' ? 'completed' : 'release_pending';
}

/** Versão para webhook/consulta: uma falha no repasse não pode desfazer a confirmação do pagamento. */
async function releaseDepositSafely(id: number) {
  try {
    await releaseProposalDeposit(id);
  } catch (error) {
    console.error(
      `[asaas] Repasse do sinal da proposta ${id} pendente:`,
      error instanceof Error ? error.message : error,
    );
  }
}

/** Ação manual no chat: também serve para tentar de novo um repasse que falhou. */
export async function approveChatProposal(
  id: number,
  conversationId: string,
  buyerId: number,
) {
  const order = await prisma.customOrder.findFirst({
    where: {
      custom_order_id: id,
      payment_enabled: true,
      buyer_id: buyerId,
      chat_messages: { some: { conversation_id: conversationId } },
    },
  });
  if (!order) throw AppError.notFound('Proposta não encontrada.');
  if (order.status === 'completed' || order.status === 'release_pending')
    return order.status;
  if (!order.deposit_session_id?.startsWith('asaas:')) {
    await approveProposalDelivery(id, conversationId, buyerId);
    return 'completed';
  }
  const status = await releaseProposalDeposit(id);
  if (status === 'balance_paid') {
    throw AppError.conflict(
      'O sinal ainda está sendo liquidado pelo Asaas. O repasse será feito automaticamente assim que for liberado.',
    );
  }
  return status;
}
