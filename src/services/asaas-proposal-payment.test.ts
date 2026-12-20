import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveChatProposal,
  createAsaasProposalCheckout,
  handleAsaasProposalEvent,
  syncAsaasDepositPayment,
  verifyAsaasProposalPayment,
} from './asaas-proposal-payment.service.js';

const { asaas, tx } = vi.hoisted(() => ({
  asaas: vi.fn(),
  tx: {
    $queryRaw: vi.fn(),
    asaasSandboxSellerAccount: { findUnique: vi.fn() },
    customOrder: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  },
}));
vi.mock('../lib/asaas.js', () => ({
  asaas,
  decryptKey: vi.fn(() => 'seller-key'),
  getAsaasApiKey: vi.fn(() => 'platform-key'),
  AsaasError: class AsaasError extends Error {},
}));
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    ...tx,
    $transaction: (callback: (transaction: typeof tx) => unknown) =>
      callback(tx),
  },
}));
vi.mock('../lib/stripe.js', () => ({ getStripe: vi.fn() }));
const { getFee } = vi.hoisted(() => ({ getFee: vi.fn() }));
vi.mock('../repositories/settings.repository.js', () => ({
  settingsRepository: { getFixedFeeCents: getFee },
}));

const order = {
  custom_order_id: 42,
  seller_id: 2,
  budget: 500,
  currency: 'BRL',
  title: 'UGC',
  status: 'balance_paid',
  deposit_session_id: 'asaas:deposit',
  balance_session_id: 'asaas:balance',
  platform_fee_cents: null as number | null,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('ASAAS_ENV', 'sandbox');
  vi.stubEnv('ASAAS_WEBHOOK_TOKEN', 'mock');
  vi.stubEnv('ASAAS_WEBHOOK_URL', 'https://api.test/api/asaas/webhook');
  vi.stubEnv('ASAAS_CHECKOUT_CLIENT_URL', 'https://shop.test');
  tx.customOrder.findFirst.mockResolvedValue(order);
  tx.customOrder.updateMany.mockResolvedValue({ count: 1 });
  tx.asaasSandboxSellerAccount.findUnique.mockResolvedValue({
    wallet_id: 'wallet',
    encrypted_key: 'encrypted',
  });
});

afterEach(() => vi.unstubAllEnvs());

describe('sinal de propostas no Asaas', () => {
  it('cobra o sinal por Pix ou cartão sem split', async () => {
    tx.$queryRaw.mockResolvedValue([
      { ...order, status: 'pending', deposit_session_id: null },
    ]);
    asaas
      .mockResolvedValueOnce({ general: 'APPROVED' })
      .mockResolvedValueOnce({ id: 'checkout' });

    await expect(
      createAsaasProposalCheckout(42, 1, 'deposit'),
    ).resolves.toEqual({
      url: 'https://sandbox.asaas.com/checkoutSession/show?id=checkout',
    });
    const [path, key, body] = asaas.mock.calls[1]!;
    expect([path, key, body.billingTypes]).toEqual([
      '/checkouts',
      'platform-key',
      ['PIX', 'CREDIT_CARD'],
    ]);
    expect(body).not.toHaveProperty('splits');
  });

  it('envia o percentual do repasse no campo esperado pelo checkout', async () => {
    tx.$queryRaw.mockResolvedValue([
      { ...order, status: 'delivered', balance_session_id: null },
    ]);
    asaas
      .mockResolvedValueOnce({ general: 'APPROVED' })
      .mockResolvedValueOnce({ id: 'checkout' });

    await createAsaasProposalCheckout(42, 1, 'balance');

    expect(asaas).toHaveBeenLastCalledWith(
      '/checkouts',
      'platform-key',
      expect.objectContaining({
        splits: [{ walletId: 'wallet', percentageValue: 97.5 }],
      }),
    );
  });

  it('repassa o sinal automaticamente quando o pagamento final é confirmado', async () => {
    asaas
      .mockResolvedValueOnce({
        data: [{ status: 'RECEIVED', value: 250, netValue: 240 }],
      })
      .mockResolvedValueOnce({ data: [{ status: 'CONFIRMED', value: 250 }] })
      .mockResolvedValueOnce({ id: 'transfer', status: 'DONE' });

    await handleAsaasProposalEvent({
      event: 'CHECKOUT_PAID',
      checkout: { id: 'balance', status: 'PAID' },
    });

    expect(tx.customOrder.updateMany).toHaveBeenNthCalledWith(1, {
      where: {
        custom_order_id: 42,
        balance_session_id: 'asaas:balance',
        status: 'delivered',
      },
      data: { status: 'balance_paid' },
    });
    expect(asaas).toHaveBeenLastCalledWith('/transfers/', 'platform-key', {
      value: 234,
      walletId: 'wallet',
      externalReference: expect.stringMatching(/^chat-release-/),
    });
  });

  it('mantém o sinal retido enquanto ele não foi liquidado e repassa quando o Asaas liquida', async () => {
    asaas
      .mockResolvedValueOnce({
        data: [{ status: 'CONFIRMED', value: 250, netValue: 240 }],
      })
      .mockResolvedValueOnce({ data: [{ status: 'CONFIRMED', value: 250 }] });
    await handleAsaasProposalEvent({
      event: 'CHECKOUT_PAID',
      checkout: { id: 'balance', status: 'PAID' },
    });
    expect(asaas).not.toHaveBeenCalledWith(
      '/transfers/',
      expect.anything(),
      expect.anything(),
    );

    asaas
      .mockResolvedValueOnce({
        data: [{ status: 'RECEIVED', value: 250, netValue: 240 }],
      })
      .mockResolvedValueOnce({ data: [{ status: 'CONFIRMED', value: 250 }] })
      .mockResolvedValueOnce({ id: 'transfer', status: 'DONE' });
    await handleAsaasProposalEvent({
      event: 'PAYMENT_RECEIVED',
      payment: { checkoutSession: 'deposit', status: 'RECEIVED', value: 250 },
    });
    expect(asaas).toHaveBeenLastCalledWith(
      '/transfers/',
      'platform-key',
      expect.objectContaining({ value: 234 }),
    );
  });

  it('não repassa o sinal antes do pagamento final', async () => {
    tx.customOrder.findFirst.mockResolvedValue({ ...order, status: 'pending' });
    await handleAsaasProposalEvent({
      event: 'PAYMENT_RECEIVED',
      payment: { checkoutSession: 'deposit', status: 'RECEIVED', value: 250 },
    });
    expect(asaas).not.toHaveBeenCalled();
  });

  it('recupera um sinal já pago consultando a sessão vinculada ao comprador', async () => {
    tx.customOrder.findFirst.mockResolvedValue({ ...order, status: 'pending' });
    asaas.mockResolvedValue({ data: [{ status: 'RECEIVED', value: 250 }] });

    await verifyAsaasProposalPayment(42, 1, 'deposit');

    expect(asaas).toHaveBeenCalledExactlyOnceWith(
      '/payments?checkoutSession=deposit',
      'platform-key',
    );
    expect(tx.customOrder.updateMany).toHaveBeenCalledWith({
      where: {
        custom_order_id: 42,
        buyer_id: 1,
        status: { in: ['pending', 'cancelled'] },
        deposit_session_id: 'asaas:deposit',
      },
      data: { status: 'in_progress' },
    });
  });

  it('ignora cobrança não paga ou de outro valor na consulta ao Asaas', async () => {
    asaas.mockResolvedValue({
      data: [
        { status: 'PENDING', value: 250 },
        { status: 'RECEIVED', value: 200 },
      ],
    });
    await expect(verifyAsaasProposalPayment(42, 1, 'deposit')).rejects.toThrow(
      'ainda não confirmou',
    );
    expect(tx.customOrder.updateMany).not.toHaveBeenCalled();
  });

  it('recupera a etapa ao reabrir um checkout cujo pagamento já foi confirmado', async () => {
    tx.$queryRaw.mockResolvedValue([{ ...order, status: 'pending' }]);
    asaas.mockResolvedValue({ data: [{ status: 'CONFIRMED', value: 250 }] });
    await expect(
      createAsaasProposalCheckout(42, 1, 'deposit'),
    ).resolves.toEqual({
      url: 'https://shop.test/client/vendedor/2?chat=1',
    });
    expect(asaas).toHaveBeenCalledOnce();
    expect(tx.customOrder.update).toHaveBeenCalledWith({
      where: { custom_order_id: 42 },
      data: { status: 'in_progress' },
      select: { custom_order_id: true },
    });
  });

  it('aceita a confirmação da cobrança Asaas vinculada como alternativa ao evento de checkout', async () => {
    await handleAsaasProposalEvent({
      event: 'PAYMENT_RECEIVED',
      payment: { checkoutSession: 'deposit', status: 'RECEIVED', value: 250 },
    });
    expect(tx.customOrder.updateMany).toHaveBeenCalledWith({
      where: {
        custom_order_id: 42,
        deposit_session_id: 'asaas:deposit',
        status: { in: ['pending', 'cancelled'] },
      },
      data: { status: 'in_progress' },
    });
  });

  it('o saldo continua exigindo a etapa anterior, sem reativar propostas excluídas', async () => {
    tx.customOrder.findFirst.mockResolvedValue({
      ...order,
      status: 'delivered',
    });
    await handleAsaasProposalEvent({
      event: 'CHECKOUT_PAID',
      checkout: { id: 'balance', status: 'PAID' },
    });
    expect(tx.customOrder.updateMany).toHaveBeenCalledWith({
      where: {
        custom_order_id: 42,
        balance_session_id: 'asaas:balance',
        status: 'delivered',
      },
      data: { status: 'balance_paid' },
    });
  });

  it('antes de excluir, registra o sinal que o Asaas já confirmou', async () => {
    tx.customOrder.findFirst.mockResolvedValue({
      ...order,
      status: 'pending',
      platform_fee_cents: 0,
    });
    asaas.mockResolvedValue({ data: [{ status: 'RECEIVED', value: 250 }] });
    await expect(syncAsaasDepositPayment(42)).resolves.toBe(true);
    expect(tx.customOrder.updateMany).toHaveBeenCalledWith({
      where: {
        custom_order_id: 42,
        deposit_session_id: 'asaas:deposit',
        status: 'pending',
      },
      data: { status: 'in_progress' },
    });
  });

  it('libera a exclusão quando o sinal ainda não foi pago', async () => {
    tx.customOrder.findFirst.mockResolvedValue({
      ...order,
      status: 'pending',
      platform_fee_cents: 0,
    });
    asaas.mockResolvedValue({ data: [{ status: 'PENDING', value: 250 }] });
    await expect(syncAsaasDepositPayment(42)).resolves.toBe(false);
    expect(tx.customOrder.updateMany).not.toHaveBeenCalled();
  });

  it('repassa o sinal liquidado após a aprovação', async () => {
    asaas
      .mockResolvedValueOnce({
        data: [{ status: 'RECEIVED', value: 250, netValue: 240 }],
      })
      .mockResolvedValueOnce({ data: [{ status: 'CONFIRMED', value: 250 }] })
      .mockResolvedValueOnce({ id: 'transfer', status: 'DONE' });

    await expect(approveChatProposal(42, '1_2', 1)).resolves.toBe('completed');
    expect(asaas).toHaveBeenLastCalledWith('/transfers/', 'platform-key', {
      value: 234,
      walletId: 'wallet',
      externalReference: expect.stringMatching(/^chat-release-/),
    });
  });

  it('aguarda o webhook quando o resultado do repasse é incerto', async () => {
    asaas
      .mockResolvedValueOnce({
        data: [{ status: 'RECEIVED', value: 250, netValue: 240 }],
      })
      .mockResolvedValueOnce({ data: [{ status: 'RECEIVED', value: 250 }] })
      .mockRejectedValueOnce(new Error('timeout'));
    await expect(approveChatProposal(42, '1_2', 1)).resolves.toBe(
      'release_pending',
    );
    const reference =
      tx.customOrder.updateMany.mock.calls[0]?.[0].data
        .asaas_transfer_reference;
    tx.customOrder.findFirst.mockResolvedValueOnce({
      ...order,
      status: 'release_pending',
    });
    await expect(approveChatProposal(42, '1_2', 1)).resolves.toBe(
      'release_pending',
    );
    expect(asaas).toHaveBeenCalledTimes(3);
    await handleAsaasProposalEvent({
      event: 'TRANSFER_DONE',
      transfer: { externalReference: reference },
    });
    expect(tx.customOrder.updateMany).toHaveBeenLastCalledWith({
      where: { asaas_transfer_reference: reference, status: 'release_pending' },
      data: { status: 'completed' },
    });
  });

  it('cobra a taxa fixa da loja junto com o sinal e grava o valor na proposta', async () => {
    getFee.mockResolvedValue(200);
    tx.$queryRaw.mockResolvedValue([
      { ...order, status: 'pending', deposit_session_id: null },
    ]);
    asaas
      .mockResolvedValueOnce({ general: 'APPROVED' })
      .mockResolvedValueOnce({ id: 'checkout' });

    await createAsaasProposalCheckout(42, 1, 'deposit');

    expect(asaas.mock.calls[1]![2].items).toEqual([
      { name: 'Sinal: UGC', quantity: 1, value: 250 },
      { name: 'Taxa da plataforma', quantity: 1, value: 2 },
    ]);
    expect(tx.customOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { deposit_session_id: 'asaas:checkout', platform_fee_cents: 200 },
      }),
    );
  });

  it('com a taxa fixa, o saldo vai integralmente ao vendedor', async () => {
    tx.$queryRaw.mockResolvedValue([
      {
        ...order,
        status: 'delivered',
        balance_session_id: null,
        platform_fee_cents: 200,
      },
    ]);
    asaas
      .mockResolvedValueOnce({ general: 'APPROVED' })
      .mockResolvedValueOnce({ id: 'checkout' });
    await createAsaasProposalCheckout(42, 1, 'balance');
    const body = asaas.mock.calls[1]![2];
    expect(body.splits).toEqual([{ walletId: 'wallet', percentageValue: 100 }]);
    expect(body.items).toHaveLength(1);
  });

  it('repassa o sinal sem a taxa, proporcional ao líquido do Asaas', async () => {
    tx.customOrder.findFirst.mockResolvedValue({
      ...order,
      platform_fee_cents: 200,
    });
    // Sinal 250 + taxa 2 = 252 cobrados; líquido 247,96 após tarifas do Asaas.
    asaas
      .mockResolvedValueOnce({
        data: [{ status: 'RECEIVED', value: 252, netValue: 247.96 }],
      })
      .mockResolvedValueOnce({ data: [{ status: 'CONFIRMED', value: 250 }] })
      .mockResolvedValueOnce({ id: 'transfer', status: 'DONE' });

    await handleAsaasProposalEvent({
      event: 'CHECKOUT_PAID',
      checkout: { id: 'balance', status: 'PAID' },
    });

    expect(asaas).toHaveBeenLastCalledWith(
      '/transfers/',
      'platform-key',
      expect.objectContaining({
        value: 245.99,
        walletId: 'wallet',
      }),
    );
  });
});
