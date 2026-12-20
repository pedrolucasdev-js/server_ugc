import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { refundAsaasOrder } from './asaas-order-refund.js';

const { asaas, findOrderById, updateMany } = vi.hoisted(() => ({
  asaas: vi.fn(),
  findOrderById: vi.fn(),
  updateMany: vi.fn(),
}));
vi.mock('../lib/asaas.js', () => ({
  asaas,
  getAsaasApiKey: () => 'test-key',
  AsaasError: class AsaasError extends Error {},
}));
vi.mock('../lib/prisma.js', () => ({ prisma: { order: { updateMany } } }));
vi.mock('../repositories/order.repository.js', () => ({
  OrderRepository: class {
    findOrderById = findOrderById;
  },
}));

const order = {
  order_id: 15,
  buyer_id: 3,
  status: 'completed',
  asaas_checkout_id: 'checkout-a',
  total_price: 32.5,
  transaction_code: 'tx-a',
  items: [],
};
const payment = {
  id: 'pay_example',
  value: 32.5,
  status: 'RECEIVED',
  billingType: 'PIX',
  checkoutSession: 'checkout-a',
  externalReference: 'tx-a',
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('ASAAS_WEBHOOK_TOKEN', 'test-webhook');
  findOrderById.mockResolvedValue(order);
  asaas.mockResolvedValueOnce({ data: [payment], hasMore: false });
  updateMany.mockResolvedValue({ count: 1 });
});
afterEach(() => vi.unstubAllEnvs());

it('valida o dono e bloqueia pedidos já baixados antes de consultar o Asaas', async () => {
  await expect(refundAsaasOrder(15, 4, 'Motivo')).rejects.toMatchObject({
    statusCode: 404,
  });
  findOrderById.mockResolvedValue({
    ...order,
    items: [{ downloaded_at: new Date() }],
  });
  await expect(refundAsaasOrder(15, 3, 'Motivo')).rejects.toMatchObject({
    statusCode: 409,
  });
  expect(asaas).not.toHaveBeenCalled();
});

it('reserva o pedido antes de pedir estorno integral e mantém o status pendente', async () => {
  findOrderById
    .mockResolvedValueOnce(order)
    .mockResolvedValue({ ...order, status: 'refund_pending' });
  asaas.mockResolvedValueOnce({ ...payment, status: 'REFUND_IN_PROGRESS' });
  await expect(refundAsaasOrder(15, 3, 'Motivo')).resolves.toMatchObject({
    status: 'refund_pending',
  });
  expect(asaas).toHaveBeenNthCalledWith(
    2,
    '/payments/pay_example/refund',
    'test-key',
    {
      description: 'Reembolso solicitado na loja',
    },
  );
  expect(updateMany).toHaveBeenCalledTimes(1);
  expect(updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        buyer_id: 3,
        status: 'completed',
        downloaded_at: null,
      }),
    }),
  );
  expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
    asaas.mock.invocationCallOrder[1]!,
  );
});

it('não repete a operação quando o pedido já está em processamento', async () => {
  findOrderById.mockResolvedValue({ ...order, status: 'refund_pending' });
  await expect(refundAsaasOrder(15, 3, 'Motivo')).resolves.toMatchObject({
    status: 'refund_pending',
  });
  expect(asaas).toHaveBeenCalledTimes(1);
  expect(updateMany).not.toHaveBeenCalled();
});

it('não pede estorno se o pedido mudou durante a solicitação', async () => {
  updateMany.mockResolvedValue({ count: 0 });
  await expect(refundAsaasOrder(15, 3, 'Motivo')).rejects.toMatchObject({
    statusCode: 409,
  });
  expect(asaas).toHaveBeenCalledTimes(1);
});

it('não estorna uma cobrança com valor divergente', async () => {
  asaas
    .mockReset()
    .mockResolvedValue({ data: [{ ...payment, value: 10 }], hasMore: false });
  await expect(refundAsaasOrder(15, 3, 'Motivo')).rejects.toMatchObject({
    statusCode: 409,
  });
  expect(updateMany).not.toHaveBeenCalled();
});
