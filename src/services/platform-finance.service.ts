import { AppError } from '../errors/app-error.js';
import { asaas, getAsaasApiKey } from '../lib/asaas.js';
import { prisma } from '../lib/prisma.js';

/**
 * Visão financeira do dono da plataforma: quanto a loja vendeu, quanto ficou de taxa
 * para a plataforma e quanto foi para cada vendedor (via split do Asaas).
 *
 * Cada pedido pago tem um único vendedor. O comprador paga produtos + taxa fixa; a taxa
 * fica na conta principal e o valor dos produtos (já com o cupom descontado) vai para a
 * subconta do vendedor. As tarifas de processamento do Asaas são descontadas pelo próprio
 * Asaas e não aparecem aqui.
 */

export const PERIODS = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '365d': 365,
  all: null,
} as const;
export type Period = keyof typeof PERIODS;

const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);

export async function requireMaster(userId: number) {
  const user = await prisma.user.findUnique({
    where: { user_id: userId },
    select: { role: true, masterrole: true, status: true },
  });
  if (
    user?.status !== 'active' ||
    (!user.masterrole && user.role !== 'admin')
  ) {
    throw AppError.forbidden('Acesso restrito ao Master ou administrador.');
  }
}

async function mainAccountBalance() {
  try {
    const key = getAsaasApiKey();
    if (!key) return null;
    const result = await asaas<{ balance: number }>('/finance/balance', key);
    return typeof result?.balance === 'number' ? result.balance : null;
  } catch {
    return null;
  }
}

type SellerRow = {
  sellerId: number;
  username: string;
  avatarUrl: string | null;
  orders: number;
  grossCents: number;
  feeCents: number;
  sellerCents: number;
  refundedCents: number;
  withdrawnCents: number;
};

export async function getPlatformFinance(period: Period) {
  const days = PERIODS[period];
  const since = days ? new Date(Date.now() - days * 86_400_000) : undefined;
  const environment =
    process.env.ASAAS_ENV === 'sandbox' ? 'sandbox' : 'production';

  const [orders, withdrawals, balance] = await Promise.all([
    prisma.order.findMany({
      where: {
        status: { in: ['completed', 'refunded'] },
        total_price: { gt: 0 },
        ...(since ? { created_at: { gte: since } } : {}),
      },
      select: {
        total_price: true,
        platform_fee: true,
        status: true,
        created_at: true,
        items: {
          take: 1,
          select: {
            seller: {
              select: { user_id: true, username: true, avatar_url: true },
            },
          },
        },
      },
    }),
    prisma.sellerWithdrawal.groupBy({
      by: ['user_id'],
      where: {
        environment,
        status: 'done',
        ...(since ? { requested_at: { gte: since } } : {}),
      },
      _sum: { value_cents: true },
    }),
    mainAccountBalance(),
  ]);

  const sellers = new Map<number, SellerRow>();
  const totals = {
    orders: 0,
    grossCents: 0,
    feeCents: 0,
    sellerCents: 0,
    refundedCents: 0,
    refunds: 0,
  };
  const daily = new Map<string, { grossCents: number; feeCents: number }>();

  for (const order of orders) {
    const totalCents = cents(order.total_price);
    const feeCents = Math.min(totalCents, cents(order.platform_fee));
    const seller = order.items[0]?.seller;
    const row = seller
      ? (sellers.get(seller.user_id) ?? {
          sellerId: seller.user_id,
          username: seller.username,
          avatarUrl: seller.avatar_url,
          orders: 0,
          grossCents: 0,
          feeCents: 0,
          sellerCents: 0,
          refundedCents: 0,
          withdrawnCents: 0,
        })
      : null;

    if (order.status === 'refunded') {
      totals.refunds++;
      totals.refundedCents += totalCents;
      if (row) row.refundedCents += totalCents;
    } else {
      totals.orders++;
      totals.grossCents += totalCents;
      totals.feeCents += feeCents;
      totals.sellerCents += totalCents - feeCents;
      if (row) {
        row.orders++;
        row.grossCents += totalCents;
        row.feeCents += feeCents;
        row.sellerCents += totalCents - feeCents;
      }
      const day = order.created_at.toISOString().slice(0, 10);
      const point = daily.get(day) ?? { grossCents: 0, feeCents: 0 };
      point.grossCents += totalCents;
      point.feeCents += feeCents;
      daily.set(day, point);
    }
    if (seller && row) sellers.set(seller.user_id, row);
  }

  let withdrawnCents = 0;
  for (const entry of withdrawals) {
    const value = entry._sum.value_cents ?? 0;
    withdrawnCents += value;
    const row = sellers.get(entry.user_id);
    if (row) row.withdrawnCents += value;
  }

  const money = (value: number) => value / 100;
  return {
    period,
    generatedAt: new Date().toISOString(),
    mainAccountBalance: balance,
    totals: {
      orders: totals.orders,
      gross: money(totals.grossCents),
      platformRevenue: money(totals.feeCents),
      sellersShare: money(totals.sellerCents),
      averageTicket: totals.orders
        ? money(Math.round(totals.grossCents / totals.orders))
        : 0,
      refunds: totals.refunds,
      refunded: money(totals.refundedCents),
      withdrawn: money(withdrawnCents),
      activeSellers: [...sellers.values()].filter((row) => row.orders > 0)
        .length,
    },
    daily: [...daily.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, point]) => ({
        date,
        gross: money(point.grossCents),
        platformRevenue: money(point.feeCents),
      })),
    sellers: [...sellers.values()]
      .sort((a, b) => b.grossCents - a.grossCents)
      .map((row) => ({
        sellerId: row.sellerId,
        username: row.username,
        avatarUrl: row.avatarUrl,
        orders: row.orders,
        gross: money(row.grossCents),
        platformFee: money(row.feeCents),
        sellerAmount: money(row.sellerCents),
        refunded: money(row.refundedCents),
        withdrawn: money(row.withdrawnCents),
      })),
  };
}
