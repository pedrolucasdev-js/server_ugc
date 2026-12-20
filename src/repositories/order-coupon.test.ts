import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderRepository } from './order.repository.js';

const {
  findProducts,
  createOrder,
  getFee,
  reserveProducts,
  evaluate,
  lockCoupon,
} = vi.hoisted(() => ({
  findProducts: vi.fn(),
  createOrder: vi.fn(),
  getFee: vi.fn(),
  reserveProducts: vi.fn(),
  evaluate: vi.fn(),
  lockCoupon: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: async () => ({ user_id: 2, username: 'comprador' }) },
    product: { findMany: findProducts },
    $transaction: async (run: (tx: unknown) => unknown) =>
      run({
        $queryRaw: lockCoupon,
        order: { create: createOrder },
        product: { updateMany: reserveProducts },
      }),
  },
}));

vi.mock('./settings.repository.js', () => ({
  settingsRepository: { getFixedFeeCents: getFee },
}));

vi.mock('../services/coupon.service.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/coupon.service.js')>()),
  evaluateCoupon: evaluate,
}));

const repository = new OrderRepository();
const items = [
  { product_id: 1, quantity: 1 as const },
  { product_id: 2, quantity: 1 as const },
];

beforeEach(() => {
  vi.resetAllMocks();
  findProducts.mockResolvedValue([
    { item_id: 1, title: 'Chapéu', price: 60, creator_id: 9 },
    { item_id: 2, title: 'Cabelo', price: 40, creator_id: 9 },
  ]);
  getFee.mockResolvedValue(1500);
  reserveProducts.mockResolvedValue({ count: 2 });
  evaluate.mockResolvedValue({ coupon: { coupon_id: 7 }, discountCents: 1000 });
  createOrder.mockImplementation(async ({ data }) => ({
    ...data,
    items: data.items.create,
  }));
});

describe('Pedido com cupom', () => {
  it('desconta dos produtos, mantém a taxa e divide o desconto entre os itens', async () => {
    const order = await repository.createOrder(
      2,
      { items },
      {
        asaasPending: true,
        expectedTotalCents: 10000 + 1500 - 1000,
        couponCode: 'NATAL10',
      },
    );

    expect(order).toMatchObject({
      total_price: 105,
      platform_fee: 15,
      discount_amount: 10,
      coupon_id: 7,
    });
    expect(order.items?.map((item) => item.discount_amount)).toEqual([6, 4]);
    expect(lockCoupon).toHaveBeenCalledOnce();
    // Validado antes (para conferir o total) e de novo com o cupom travado.
    expect(evaluate).toHaveBeenCalledTimes(2);
  });

  it('cancela se o cupom esgotar entre a cotação e o pagamento', async () => {
    evaluate
      .mockResolvedValueOnce({ coupon: { coupon_id: 7 }, discountCents: 1000 })
      .mockRejectedValueOnce(
        Object.assign(new Error('Este cupom esgotou.'), { statusCode: 400 }),
      );

    await expect(
      repository.createOrder(
        2,
        { items },
        {
          asaasPending: true,
          expectedTotalCents: 10500,
          couponCode: 'NATAL10',
        },
      ),
    ).rejects.toThrow(/esgotou/);
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('exige que o total esperado já inclua o desconto', async () => {
    await expect(
      repository.createOrder(
        2,
        { items },
        {
          asaasPending: true,
          expectedTotalCents: 11500,
          couponCode: 'NATAL10',
        },
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(createOrder).not.toHaveBeenCalled();
  });
});
