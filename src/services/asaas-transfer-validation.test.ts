import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  findWithdrawal,
  findProposal,
  findAccount,
  findSandboxAccount,
  findOrder,
} = vi.hoisted(() => ({
  findWithdrawal: vi.fn(),
  findProposal: vi.fn(),
  findAccount: vi.fn(),
  findSandboxAccount: vi.fn(),
  findOrder: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    sellerWithdrawal: { findFirst: findWithdrawal },
    customOrder: { findFirst: findProposal },
    asaasSellerAccount: { findFirst: findAccount },
    asaasSandboxSellerAccount: { findFirst: findSandboxAccount },
    order: { findFirst: findOrder },
  },
}));
vi.mock('./seller-withdrawal.service.js', async () => {
  const actual = await vi.importActual<
    typeof import('./seller-withdrawal.service.js')
  >('./seller-withdrawal.service.js');
  return {
    parsePixKey: actual.parsePixKey,
    destinationHash: (key: string) => `hash:${key}`,
  };
});

import { validateAsaasOperation } from './asaas-transfer-validation.service.js';

const fast = { attempts: 2, delayMs: 1 };
const withdrawal = {
  withdrawal_id: 1,
  status: 'processing',
  value_cents: 5000,
  asaas_transfer_id: 'tra_1',
  destination_hash: 'hash:vendedor@exemplo.com',
  external_reference: 'wd_abc',
};
const transfer = (extra: object = {}) => ({
  type: 'TRANSFER',
  transfer: {
    id: 'tra_1',
    value: 50,
    status: 'PENDING',
    bankAccount: { pixAddressKey: 'vendedor@exemplo.com' },
    ...extra,
  },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('ASAAS_ENV', 'production');
  findWithdrawal.mockResolvedValue(withdrawal);
  findProposal.mockResolvedValue(null);
  findAccount.mockResolvedValue(null);
  findSandboxAccount.mockResolvedValue(null);
  findOrder.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

describe('saque do vendedor', () => {
  it('aprova o saque registrado com mesmo valor e mesma chave', async () => {
    expect(await validateAsaasOperation(transfer(), fast)).toEqual({
      status: 'APPROVED',
    });
  });

  it('recusa valor diferente', async () => {
    expect(
      await validateAsaasOperation(transfer({ value: 50.01 }), fast),
    ).toMatchObject({ status: 'REFUSED' });
  });

  it('recusa chave de destino diferente', async () => {
    const result = await validateAsaasOperation(
      transfer({ bankAccount: { pixAddressKey: 'outra@pessoa.com' } }),
      fast,
    );
    expect(result).toMatchObject({
      status: 'REFUSED',
      refuseReason: expect.stringMatching(/chave Pix/),
    });
  });

  it('recusa transferência que a plataforma não pediu, depois de esperar o registro', async () => {
    findWithdrawal.mockResolvedValue(null);
    expect(await validateAsaasOperation(transfer(), fast)).toMatchObject({
      status: 'REFUSED',
    });
    expect(findWithdrawal).toHaveBeenCalledTimes(2);
  });

  it('acha o saque cujo id ainda não foi salvo na segunda tentativa', async () => {
    findWithdrawal.mockResolvedValueOnce(null).mockResolvedValueOnce({
      ...withdrawal,
      asaas_transfer_id: null,
      status: 'requested',
    });
    expect(await validateAsaasOperation(transfer(), fast)).toEqual({
      status: 'APPROVED',
    });
  });

  it('recusa saque já concluído ou falho', async () => {
    findWithdrawal.mockResolvedValue({ ...withdrawal, status: 'done' });
    expect(await validateAsaasOperation(transfer(), fast)).toMatchObject({
      status: 'REFUSED',
    });
  });
});

describe('outras operações', () => {
  it('aprova repasse de proposta registrado e recusa o desconhecido', async () => {
    findProposal.mockResolvedValueOnce({ custom_order_id: 9 });
    expect(
      await validateAsaasOperation(
        transfer({ externalReference: 'chat-release-1' }),
        fast,
      ),
    ).toEqual({ status: 'APPROVED' });
    expect(
      await validateAsaasOperation(
        transfer({ externalReference: 'chat-release-2' }),
        fast,
      ),
    ).toMatchObject({ status: 'REFUSED' });
  });

  it('aprova split só para carteira de vendedor da plataforma', async () => {
    findAccount.mockResolvedValueOnce({ user_id: 3 });
    expect(
      await validateAsaasOperation(
        { type: 'PAYMENT_SPLIT', paymentSplit: { id: 's1', walletId: 'w1' } },
        fast,
      ),
    ).toEqual({ status: 'APPROVED' });
    expect(
      await validateAsaasOperation(
        { type: 'PAYMENT_SPLIT', paymentSplit: { id: 's2', walletId: 'w2' } },
        fast,
      ),
    ).toMatchObject({ status: 'REFUSED' });
  });

  it('aprova estorno Pix pedido em Meus Pedidos', async () => {
    findOrder.mockResolvedValueOnce({ order_id: 4 });
    expect(
      await validateAsaasOperation(
        {
          type: 'PIX_REFUND',
          pixRefund: { payment: { externalReference: 'TX-1' } },
        },
        fast,
      ),
    ).toEqual({ status: 'APPROVED' });
  });

  it('recusa QR Code, boleto, recarga e eventos sem tipo', async () => {
    for (const type of [
      'PIX_QR_CODE',
      'BILL',
      'MOBILE_PHONE_RECHARGE',
      undefined,
    ]) {
      expect(await validateAsaasOperation({ type }, fast)).toMatchObject({
        status: 'REFUSED',
      });
    }
    expect(await validateAsaasOperation(null, fast)).toMatchObject({
      status: 'REFUSED',
    });
  });
});
