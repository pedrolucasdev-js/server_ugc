import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderRepository } from './order.repository.js';

const { findProducts, createOrder, getFee, reserveProducts } = vi.hoisted(
  () => ({
    findProducts: vi.fn(),
    createOrder: vi.fn(),
    getFee: vi.fn(),
    reserveProducts: vi.fn(),
  }),
);

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: async () => ({ user_id: 2, username: 'comprador' }) },
    product: { findMany: findProducts },
    $transaction: async (run: (tx: unknown) => unknown) =>
      run({
        order: { create: createOrder },
        product: { updateMany: reserveProducts },
      }),
  },
}));

vi.mock('./settings.repository.js', () => ({
  settingsRepository: { getFixedFeeCents: getFee },
}));

const repository = new OrderRepository();
const items = [{ product_id: 1, quantity: 3 }];

beforeEach(() => {
  vi.resetAllMocks();
  findProducts.mockResolvedValue([
    { item_id: 1, title: 'Produto', price: 100 },
  ]);
  getFee.mockResolvedValue(1500);
  reserveProducts.mockResolvedValue({ count: 1 });
  createOrder.mockImplementation(async ({ data }) => ({
    ...data,
    items: data.items.create,
  }));
});

describe('Taxa fixa por pedido', () => {
  it('rejeita o segundo checkout quando outro pedido já reservou o item', async () => {
    reserveProducts.mockResolvedValue({ count: 0 });
    await expect(
      repository.createOrder(
        2,
        { items: [{ product_id: 1, quantity: 1 }] },
        { asaasPending: true, expectedTotalCents: 11500 },
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(createOrder).not.toHaveBeenCalled();
  });
  it('impede a criação direta de pedido pago e consulta apenas produtos publicados', async () => {
    await expect(repository.createOrder(2, { items })).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(findProducts).toHaveBeenCalledWith({
      where: { item_id: { in: [1] }, status: 'published' },
    });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('cobra R$ 15,00 uma única vez e registra o valor aplicado no pedido', async () => {
    const order = await repository.createOrder(
      2,
      { items },
      { asaasPending: true, expectedTotalCents: 31500 },
    );

    expect(order).toMatchObject({
      status: 'pending',
      total_price: 315,
      platform_fee: 15,
    });
    expect(createOrder).toHaveBeenCalledOnce();
  });

  it('rejeita um total desatualizado antes de criar o pedido', async () => {
    await expect(
      repository.createOrder(
        2,
        { items },
        {
          asaasPending: true,
          expectedTotalCents: 30000,
        },
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('preserva pedidos gratuitos mesmo quando a taxa está configurada', async () => {
    findProducts.mockResolvedValue([
      { item_id: 1, title: 'Produto gratuito', price: 0 },
    ]);
    const order = await repository.createOrder(2, { items });

    expect(order).toMatchObject({ total_price: 0, platform_fee: 0 });
    expect(getFee).not.toHaveBeenCalled();
  });

  it('preserva o total pago e a taxa da sessão Stripe', async () => {
    const order = await repository.createOrder(
      2,
      { items },
      {
        stripeSessionId: 'cs_test',
        totalCents: 16500,
        feeCents: 1500,
        unitPrices: new Map([[1, 5000]]),
      },
    );

    expect(order).toMatchObject({ total_price: 165, platform_fee: 15 });
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          items: {
            create: [expect.objectContaining({ price_at_purchase: 50 })],
          },
        }),
      }),
    );
    expect(getFee).not.toHaveBeenCalled();
  });
});
