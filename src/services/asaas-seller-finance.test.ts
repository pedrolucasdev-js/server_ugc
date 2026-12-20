import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getAsaasSellerFinance } from './asaas-seller-finance.js';

const { asaas, findAccount, findSandboxAccount, findProposals } = vi.hoisted(
  () => ({
    asaas: vi.fn(),
    findAccount: vi.fn(),
    findSandboxAccount: vi.fn(),
    findProposals: vi.fn(),
  }),
);

vi.mock('../lib/asaas.js', () => ({
  asaas,
  decryptKey: () => 'seller-key',
  getAsaasApiKey: () => 'platform-key',
}));
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    asaasSellerAccount: { findUnique: findAccount },
    asaasSandboxSellerAccount: { findUnique: findSandboxAccount },
    customOrder: { findMany: findProposals },
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('ASAAS_ENV', 'production');
  findAccount.mockResolvedValue({ encrypted_key: 'encrypted' });
  findProposals.mockResolvedValue([]);
});
afterEach(() => vi.unstubAllEnvs());

it('soma valores do Asaas em centavos, exclui splits estornados e vincula transferências ao vendedor', async () => {
  findProposals.mockResolvedValue([
    { asaas_transfer_reference: 'proposal-42' },
  ]);
  asaas.mockImplementation(async (path, key) => {
    if (path === '/finance/balance' && key === 'seller-key')
      return { balance: 50.12 };
    if (
      path === '/payments/splits/received?limit=100&offset=0' &&
      key === 'seller-key'
    ) {
      return {
        hasMore: true,
        data: [
          { id: 'split-1', status: 'DONE', totalValue: 23.49 },
          { id: 'split-2', status: 'REFUNDED', totalValue: 90 },
        ],
      };
    }
    if (
      path === '/payments/splits/received?limit=100&offset=2' &&
      key === 'seller-key'
    ) {
      return {
        hasMore: false,
        data: [
          { id: 'split-1', status: 'DONE', totalValue: 23.49 },
          { id: 'split-3', status: 'AWAITING_CREDIT', totalValue: 12.35 },
          { id: 'split-4', status: 'PENDING', totalValue: 99 },
          { id: 'split-5', status: 'AWAITING_CREDIT', totalValue: null },
        ],
      };
    }
    if (
      path === '/transfers?type=ASAAS_ACCOUNT&limit=100&offset=0' &&
      key === 'platform-key'
    ) {
      return {
        hasMore: false,
        data: [
          {
            id: 'other-seller',
            status: 'DONE',
            externalReference: 'other',
            value: 500,
          },
          {
            id: 'proposal',
            status: 'DONE',
            externalReference: 'proposal-42',
            value: 30.51,
          },
        ],
      };
    }
    throw new Error('Rota ou credencial inesperada');
  });

  await expect(getAsaasSellerFinance(7)).resolves.toMatchObject({
    state: 'ready',
    balance: 50.12,
    received: 54,
    pending: 12.35,
    pendingWithoutAmount: 1,
  });
  expect(findAccount).toHaveBeenCalledWith(
    expect.objectContaining({ where: { user_id: 7 } }),
  );
  expect(findProposals).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { seller_id: 7, asaas_transfer_reference: { not: null } },
    }),
  );
});

it('indica conta sem cadastro sem consultar a API do Asaas', async () => {
  findAccount.mockResolvedValue(null);
  await expect(getAsaasSellerFinance(7)).resolves.toEqual({
    state: 'unconfigured',
  });
  expect(asaas).not.toHaveBeenCalled();
});

it('no sandbox, uma conta de produção existente não substitui o cadastro de teste', async () => {
  vi.stubEnv('ASAAS_ENV', 'sandbox');
  findSandboxAccount.mockResolvedValue(null);
  await expect(getAsaasSellerFinance(7)).resolves.toEqual({
    state: 'unconfigured',
  });
  expect(findSandboxAccount).toHaveBeenCalledWith({ where: { user_id: 7 } });
  expect(findAccount).not.toHaveBeenCalled();
  expect(asaas).not.toHaveBeenCalled();
});
