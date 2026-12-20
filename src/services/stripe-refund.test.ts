import { beforeEach, expect, it, vi } from 'vitest';
import { StripeService } from './stripe.service.js';
import type { OrderRepository } from '../repositories/order.repository.js';

const { update, refund } = vi.hoisted(() => ({
  update: vi.fn(),
  refund: vi.fn(),
}));
vi.mock('../lib/prisma.js', () => ({
  prisma: { order: { updateMany: update } },
}));
vi.mock('../lib/stripe.js', () => ({
  getStripe: () => ({ refunds: { create: refund } }),
}));

const order = {
  order_id: 27,
  buyer_id: 12,
  status: 'completed',
  stripe_payment_intent_id: 'pi_example',
  items: [],
};
const findOrderById = vi.fn();
const service = new StripeService({
  findOrderById,
} as unknown as OrderRepository);

beforeEach(() => {
  vi.resetAllMocks();
  findOrderById.mockResolvedValue(order);
});

it('bloqueia o estorno se o pedido mudou antes de chamar o Stripe', async () => {
  update.mockResolvedValue({ count: 0 });
  await expect(
    service.refundOrder(12, 'buyer', { order_id: 27 }),
  ).rejects.toMatchObject({ statusCode: 409 });
  expect(update).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        status: 'completed',
        downloaded_at: null,
        items: { none: { downloaded_at: { not: null } } },
      }),
    }),
  );
  expect(refund).not.toHaveBeenCalled();
});

it('mantém o pedido pendente enquanto o Stripe não confirmou o estorno', async () => {
  findOrderById
    .mockResolvedValueOnce(order)
    .mockResolvedValue({ ...order, status: 'refund_pending' });
  update.mockResolvedValue({ count: 1 });
  refund.mockResolvedValue({ status: 'pending' });
  await expect(
    service.refundOrder(12, 'buyer', { order_id: 27 }),
  ).resolves.toMatchObject({ status: 'refund_pending' });
  expect(update).toHaveBeenCalledTimes(1);
  expect(refund).toHaveBeenCalledWith(
    expect.objectContaining({ payment_intent: 'pi_example' }),
    { idempotencyKey: 'marketplace-order-refund-27' },
  );
});
