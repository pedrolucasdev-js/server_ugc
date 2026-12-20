import { beforeEach, describe, expect, it, vi } from 'vitest';
import { approveProposalDelivery } from './proposal-payment.service.js';

const { tx, stripe } = vi.hoisted(() => ({
  tx: {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
  },
  stripe: {
    checkout: { sessions: { retrieve: vi.fn() } },
    transfers: { create: vi.fn(), list: vi.fn() },
  },
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    $transaction: (callback: (transaction: typeof tx) => unknown) =>
      callback(tx),
  },
}));
vi.mock('../lib/stripe.js', () => ({ getStripe: () => stripe }));

const order = {
  buyer_id: 1,
  seller_id: 2,
  budget: 500,
  currency: 'BRL',
  title: 'UGC',
  status: 'balance_paid',
  deposit_session_id: 'cs_deposit',
};

beforeEach(() => {
  vi.resetAllMocks();
  tx.$queryRaw.mockResolvedValue([order]);
  stripe.checkout.sessions.retrieve.mockResolvedValue({
    payment_status: 'paid',
    amount_total: 25000,
    currency: 'brl',
    metadata: { hold_deposit: '1' },
    payment_intent: {
      transfer_group: 'proposal-deposit-42',
      metadata: { proposal_seller_account: 'acct_seller' },
      latest_charge: {
        id: 'ch_deposit',
        paid: true,
        amount_refunded: 0,
        disputed: false,
      },
    },
  });
  stripe.transfers.list.mockResolvedValue({ data: [] });
});

describe('sinal de propostas antigas pagas pela Stripe', () => {
  it('aguarda a confirmação do saldo antes de permitir a aprovação', async () => {
    tx.$queryRaw.mockResolvedValue([{ ...order, status: 'delivered' }]);
    await expect(approveProposalDelivery(42, '1_2', 1)).rejects.toThrow(
      'pagamento do saldo',
    );
    expect(stripe.transfers.create).not.toHaveBeenCalled();
  });

  it('repassa o sinal líquido quando o comprador aprova', async () => {
    await expect(approveProposalDelivery(42, '1_2', 1)).resolves.toBe(true);
    expect(stripe.transfers.create).toHaveBeenCalledWith(
      {
        amount: 24375,
        currency: 'brl',
        destination: 'acct_seller',
        source_transaction: 'ch_deposit',
        transfer_group: 'proposal-deposit-42',
      },
      { idempotencyKey: 'proposal-release-ch_deposit' },
    );
    expect(tx.$executeRaw).toHaveBeenCalledOnce();
  });

  it('reconhece o repasse anterior se o salvamento local precisou ser repetido', async () => {
    stripe.transfers.list.mockResolvedValue({
      data: [
        {
          source_transaction: 'ch_deposit',
          destination: 'acct_seller',
          amount: 24375,
          currency: 'brl',
          amount_reversed: 0,
        },
      ],
    });
    await expect(approveProposalDelivery(42, '1_2', 1)).resolves.toBe(true);
    expect(stripe.transfers.create).not.toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalledOnce();
  });
});
