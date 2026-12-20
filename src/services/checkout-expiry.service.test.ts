import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findOrders, asaasCall, settle, AsaasErrorMock } = vi.hoisted(() => {
  class AsaasErrorMock extends Error {
    constructor(readonly providerStatus: number) {
      super('asaas');
    }
  }
  return {
    findOrders: vi.fn(),
    asaasCall: vi.fn(),
    settle: vi.fn(),
    AsaasErrorMock,
  };
});

vi.mock('../lib/prisma.js', () => ({
  prisma: { order: { findMany: findOrders } },
}));
vi.mock('../lib/asaas.js', () => ({
  asaas: asaasCall,
  AsaasError: AsaasErrorMock,
  getAsaasApiKey: () => '$aact_test',
}));
vi.mock('../repositories/order.repository.js', () => ({
  OrderRepository: class {
    settleReservedOrder = settle;
  },
}));

import {
  cancelBuyerPendingOrders,
  checkoutMinutes,
  expireStaleCheckouts,
  reservationDeadline,
} from './checkout-expiry.service.js';

const now = new Date('2026-12-10T12:00:00Z');
const order = (
  id: number,
  minutesAgo: number,
  checkout: string | null = `chk_${id}`,
) => ({
  order_id: id,
  asaas_checkout_id: checkout,
  created_at: new Date(now.getTime() - minutesAgo * 60_000),
});

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.ASAAS_CHECKOUT_MINUTES;
});

describe('prazo da reserva', () => {
  it('usa 30 minutos e respeita os limites do Asaas (10 a 1440)', () => {
    expect(checkoutMinutes()).toBe(30);
    expect(checkoutMinutes('5')).toBe(10);
    expect(checkoutMinutes('3000')).toBe(1440);
    expect(checkoutMinutes('abc')).toBe(30);
  });

  it('só libera depois do prazo do checkout mais 5 minutos de folga', () => {
    expect(reservationDeadline(now).toISOString()).toBe(
      '2026-12-10T11:25:00.000Z',
    );
  });
});

describe('pedidos sem pagamento', () => {
  it('encerra o checkout no Asaas e devolve os itens à loja', async () => {
    findOrders.mockResolvedValue([order(1, 40)]);
    asaasCall.mockResolvedValue({ status: 'CANCELED' });

    expect(await expireStaleCheckouts(now)).toBe(1);
    expect(asaasCall).toHaveBeenCalledWith(
      '/checkouts/chk_1/cancel',
      '$aact_test',
      {},
    );
    expect(settle).toHaveBeenCalledWith(1, 'cancelled');
    // Pedidos da Stripe ficam de fora (expiram pela própria Stripe).
    expect(findOrders.mock.calls[0]?.[0].where).toMatchObject({
      status: 'pending',
      stripe_session_id: null,
    });
  });

  it('conclui o pedido se o Asaas disser que já foi pago', async () => {
    findOrders.mockResolvedValue([order(2, 40)]);
    asaasCall.mockResolvedValue({ status: 'PAID' });

    await expireStaleCheckouts(now);
    expect(settle).toHaveBeenCalledWith(2, 'completed');
  });

  it('checkout que não existe mais no Asaas é liberado; erro desconhecido espera a próxima rodada', async () => {
    findOrders.mockResolvedValue([order(3, 40), order(4, 40)]);
    asaasCall
      .mockRejectedValueOnce(new AsaasErrorMock(404))
      .mockRejectedValueOnce(new AsaasErrorMock(400));

    expect(await expireStaleCheckouts(now)).toBe(1);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith(3, 'cancelled');
  });

  it('libera mesmo sem resposta do Asaas depois de 24 horas', async () => {
    findOrders.mockResolvedValue([order(5, 25 * 60)]);
    asaasCall.mockRejectedValue(new AsaasErrorMock(400));

    expect(await expireStaleCheckouts(now)).toBe(1);
    expect(settle).toHaveBeenCalledWith(5, 'cancelled');
  });

  it('pedido sem checkout criado (falha ao gerar) é liberado direto', async () => {
    findOrders.mockResolvedValue([order(6, 40, null)]);

    await expireStaleCheckouts(now);
    expect(asaasCall).not.toHaveBeenCalled();
    expect(settle).toHaveBeenCalledWith(6, 'cancelled');
  });
});

describe('cliente abandonou o checkout', () => {
  it('cancela só os pedidos pendentes do próprio cliente', async () => {
    findOrders.mockResolvedValue([order(7, 1)]);
    asaasCall.mockResolvedValue({ status: 'CANCELED' });

    expect(await cancelBuyerPendingOrders(42, { orderId: 7 })).toBe(1);
    expect(findOrders.mock.calls[0]?.[0].where).toMatchObject({
      buyer_id: 42,
      order_id: 7,
      status: 'pending',
    });
    expect(settle).toHaveBeenCalledWith(7, 'cancelled');
  });
});
