import type Stripe from 'stripe';
import { getStripe } from '../lib/stripe.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';

type PaymentStage = 'deposit' | 'balance';
type PaymentOrder = {
  buyer_id: number;
  seller_id: number;
  title: string;
  budget: unknown;
  currency: string;
  status: string;
  deposit_session_id: string | null;
  balance_session_id: string | null;
};

export function stageAmount(budget: unknown, stage: PaymentStage): number {
  const total = Math.round(Number(budget) * 100);
  const deposit = Math.ceil(total / 2);
  return stage === 'deposit' ? deposit : total - deposit;
}

export async function verifyProposalCheckout(
  sessionId: string,
  buyerId: number,
): Promise<void> {
  const [linked] = await prisma.$queryRaw<{ custom_order_id: number }[]>`
    SELECT custom_order_id FROM custom_orders
    WHERE buyer_id = ${buyerId} AND payment_enabled = TRUE
      AND (deposit_session_id = ${sessionId} OR balance_session_id = ${sessionId})
  `;
  if (!linked) throw AppError.notFound('Sessão de pagamento não encontrada.');
  const session = await getStripe().checkout.sessions.retrieve(sessionId);
  if (session.payment_status !== 'paid')
    throw AppError.conflict('Pagamento em confirmação.');
  await confirmProposalPayment(session);
}

export async function confirmProposalPayment(
  session: Stripe.Checkout.Session,
): Promise<void> {
  const id = Number(session.metadata?.proposal_id);
  const stage = session.metadata?.proposal_stage;
  if (
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    (stage !== 'deposit' && stage !== 'balance') ||
    session.mode !== 'payment' ||
    session.payment_status !== 'paid' ||
    session.currency !== 'brl'
  )
    return;

  const deposit = stage === 'deposit';
  const expected = deposit ? 'pending' : 'delivered';
  const next = deposit ? 'in_progress' : 'balance_paid';

  await prisma.$transaction(async (tx) => {
    const [order] = await tx.$queryRaw<PaymentOrder[]>`
      SELECT buyer_id, seller_id, title, budget, currency, status, deposit_session_id, balance_session_id
      FROM custom_orders
      WHERE custom_order_id = ${id} AND payment_enabled = TRUE
      FOR UPDATE
    `;
    if (
      !order ||
      order.status !== expected ||
      (deposit ? order.deposit_session_id : order.balance_session_id) !==
        session.id ||
      String(order.buyer_id) !== session.client_reference_id ||
      stageAmount(order.budget, stage) !== session.amount_total
    )
      return;

    await tx.$executeRaw`
      UPDATE custom_orders SET status = ${next}, updated_at = CURRENT_TIMESTAMP
      WHERE custom_order_id = ${id}
    `;
  });
}

export async function approveProposalDelivery(
  id: number,
  conversationId: string,
  buyerId: number,
): Promise<boolean> {
  return prisma.$transaction(
    async (tx) => {
      const [order] = await tx.$queryRaw<PaymentOrder[]>`
      SELECT buyer_id, seller_id, title, budget, currency, status, deposit_session_id, balance_session_id
      FROM custom_orders
      WHERE custom_order_id = ${id} AND payment_enabled = TRUE AND buyer_id = ${buyerId}
        AND EXISTS (SELECT 1 FROM chat_messages WHERE proposal_id = ${id} AND conversation_id = ${conversationId})
      FOR UPDATE
    `;
      if (!order) throw AppError.notFound('Proposta não encontrada.');
      if (order.status === 'completed') return true;
      if (order.status !== 'balance_paid' || !order.deposit_session_id) {
        throw AppError.conflict(
          'A entrega e o pagamento do saldo precisam ser confirmados antes da aprovação.',
        );
      }

      const stripe = getStripe();
      const session = await stripe.checkout.sessions.retrieve(
        order.deposit_session_id,
        {
          expand: ['payment_intent.latest_charge'],
        },
      );
      const intent = session.payment_intent;
      const amount = stageAmount(order.budget, 'deposit');
      if (
        session.payment_status !== 'paid' ||
        session.amount_total !== amount ||
        session.currency !== 'brl' ||
        !intent ||
        typeof intent === 'string'
      ) {
        throw AppError.conflict(
          'O pagamento do sinal não pôde ser confirmado.',
        );
      }

      // Old destination charges already paid the seller.
      if (!intent.transfer_data?.destination) {
        const charge = intent.latest_charge;
        const destination = intent.metadata.proposal_seller_account;
        const transferGroup = `proposal-deposit-${id}`;
        if (
          !charge ||
          typeof charge === 'string' ||
          !charge.paid ||
          charge.amount_refunded > 0 ||
          charge.disputed ||
          !destination ||
          intent.transfer_group !== transferGroup ||
          session.metadata?.hold_deposit !== '1'
        ) {
          throw AppError.conflict('O sinal não está disponível para repasse.');
        }

        // Reconcile a previous transfer if the database update failed after Stripe accepted it.
        const transfers = await stripe.transfers.list({
          transfer_group: transferGroup,
          limit: 1,
        });
        const [released] = transfers.data;
        const netAmount = amount - Math.round(amount * 0.025);
        if (released) {
          if (
            released.source_transaction !== charge.id ||
            released.destination !== destination ||
            released.amount !== netAmount ||
            released.currency !== 'brl' ||
            released.amount_reversed > 0
          ) {
            throw AppError.conflict(
              'O repasse do sinal precisa ser conferido pela plataforma.',
            );
          }
        } else {
          await stripe.transfers.create(
            {
              amount: netAmount,
              currency: 'brl',
              destination,
              source_transaction: charge.id,
              transfer_group: transferGroup,
            },
            { idempotencyKey: `proposal-release-${charge.id}` },
          );
        }
      }

      await tx.$executeRaw`
      UPDATE custom_orders SET status = 'completed', updated_at = CURRENT_TIMESTAMP
      WHERE custom_order_id = ${id}
    `;
      return true;
    },
    { timeout: 30000 },
  );
}
