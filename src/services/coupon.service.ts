import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../errors/app-error.js';
import { prisma } from '../lib/prisma.js';

/**
 * Cupons de desconto criados pelo master.
 *
 * - O desconto incide sobre o valor dos produtos (sai do valor do vendedor);
 *   a taxa fixa da plataforma não muda.
 * - Os produtos continuam custando pelo menos MIN_PRODUCTS_CENTS depois do desconto.
 * - Pedidos pendentes e concluídos contam como uso; cancelados, expirados e
 *   estornados liberam o uso.
 */
export const MIN_PRODUCTS_CENTS = 100;
const COUNTED_ORDER_STATUSES = ['pending', 'completed'];

export type CouponRow = Prisma.CouponGetPayload<object>;

type CouponRules = Pick<
  CouponRow,
  'discount_type' | 'discount_value' | 'max_discount_cents' | 'min_order_cents'
>;

export function normalizeCouponCode(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toUpperCase();
}

/** Desconto em centavos para um subtotal de produtos (sem validar datas/usos). */
export function computeDiscountCents(
  coupon: CouponRules,
  subtotalCents: number,
): number {
  if (subtotalCents <= MIN_PRODUCTS_CENTS) return 0;
  const value = Number(coupon.discount_value);
  let discount =
    coupon.discount_type === 'percent'
      ? Math.floor((subtotalCents * value) / 100)
      : Math.round(value * 100);
  if (coupon.discount_type === 'percent' && coupon.max_discount_cents) {
    discount = Math.min(discount, coupon.max_discount_cents);
  }
  return Math.max(0, Math.min(discount, subtotalCents - MIN_PRODUCTS_CENTS));
}

/**
 * Divide o desconto entre os itens, proporcional ao valor de cada um.
 * A soma das partes é exatamente o desconto (a sobra de arredondamento vai no maior item).
 */
export function allocateDiscount(
  lineTotalsCents: number[],
  discountCents: number,
): number[] {
  const total = lineTotalsCents.reduce((sum, v) => sum + v, 0);
  if (discountCents <= 0 || total <= 0) return lineTotalsCents.map(() => 0);
  const parts = lineTotalsCents.map((v) =>
    Math.floor((v * discountCents) / total),
  );
  const rest = discountCents - parts.reduce((sum, v) => sum + v, 0);
  const biggest = lineTotalsCents.indexOf(Math.max(...lineTotalsCents));
  parts[biggest] = (parts[biggest] ?? 0) + rest;
  return parts;
}

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Valida o cupom para este comprador e subtotal e devolve o desconto.
 * Lança AppError com mensagem para o cliente quando o cupom não vale.
 */
export async function evaluateCoupon(
  rawCode: unknown,
  buyerId: number,
  subtotalCents: number,
  db: Db = prisma,
  now = new Date(),
): Promise<{ coupon: CouponRow; discountCents: number }> {
  const code = normalizeCouponCode(rawCode);
  if (!code) throw AppError.badRequest('Informe o código do cupom.');

  const coupon = await db.coupon.findUnique({ where: { code } });
  if (!coupon || !coupon.is_active)
    throw AppError.badRequest('Cupom inválido ou desativado.');
  if (coupon.starts_at && coupon.starts_at > now)
    throw AppError.badRequest('Este cupom ainda não está valendo.');
  if (coupon.expires_at && coupon.expires_at <= now)
    throw AppError.badRequest('Este cupom expirou.');
  if (subtotalCents < coupon.min_order_cents) {
    throw AppError.badRequest(
      `Este cupom vale para compras a partir de R$ ${(coupon.min_order_cents / 100).toFixed(2).replace('.', ',')}.`,
    );
  }

  const [totalUses, userUses] = await Promise.all([
    coupon.max_uses
      ? db.order.count({
          where: {
            coupon_id: coupon.coupon_id,
            status: { in: COUNTED_ORDER_STATUSES },
          },
        })
      : Promise.resolve(0),
    db.order.count({
      where: {
        coupon_id: coupon.coupon_id,
        buyer_id: buyerId,
        status: { in: COUNTED_ORDER_STATUSES },
      },
    }),
  ]);
  if (coupon.max_uses && totalUses >= coupon.max_uses)
    throw AppError.badRequest('Este cupom esgotou.');
  if (userUses >= coupon.max_uses_per_user)
    throw AppError.badRequest('Você já usou este cupom.');

  const discountCents = computeDiscountCents(coupon, subtotalCents);
  if (discountCents <= 0)
    throw AppError.badRequest('Este cupom não se aplica a este carrinho.');
  return { coupon, discountCents };
}

// ---------------------------------------------------------------------------
// Gestão (master)
// ---------------------------------------------------------------------------

const optionalDate = z
  .union([
    z.string().datetime({ offset: true }),
    z.string().length(0),
    z.null(),
  ])
  .optional()
  .transform((v) => (v ? new Date(v) : v === undefined ? undefined : null));

// Campos sem valor padrão: assim uma edição parcial não sobrescreve o que não foi enviado.
const couponFields = {
  code: z
    .string()
    .trim()
    .min(3, 'O código deve ter pelo menos 3 caracteres.')
    .max(40, 'O código deve ter no máximo 40 caracteres.')
    .regex(
      /^[A-Za-z0-9_-]+$/,
      'Use apenas letras, números, hífen e sublinhado no código.',
    )
    .transform((v) => v.toUpperCase()),
  description: z.string().trim().max(255).nullable().optional(),
  discount_type: z.enum(['percent', 'fixed'], {
    message: 'Tipo de desconto inválido.',
  }),
  discount_value: z
    .number({ message: 'Informe o valor do desconto.' })
    .positive('O desconto deve ser maior que zero.')
    .max(999999.99),
  max_discount_cents: z.number().int().positive().nullable().optional(),
  min_order_cents: z.number().int().min(0).max(99_999_999).optional(),
  max_uses: z.number().int().positive().nullable().optional(),
  max_uses_per_user: z.number().int().min(1).max(1000).optional(),
  starts_at: optionalDate,
  expires_at: optionalDate,
  is_active: z.boolean().optional(),
};

function checkCoupon(data: Record<string, unknown>, ctx: z.RefinementCtx) {
  const value = data.discount_value as number | undefined;
  if (
    data.discount_type === 'percent' &&
    value !== undefined &&
    (value < 1 || value > 90)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['discount_value'],
      message: 'O percentual deve ficar entre 1% e 90%.',
    });
  }
  const starts = data.starts_at as Date | null | undefined;
  const expires = data.expires_at as Date | null | undefined;
  if (starts && expires && expires <= starts) {
    ctx.addIssue({
      code: 'custom',
      path: ['expires_at'],
      message: 'A validade deve terminar depois do início.',
    });
  }
}

const couponCreateSchema = z.object(couponFields).superRefine(checkCoupon);
const couponUpdateSchema = z
  .object(couponFields)
  .partial()
  .superRefine(checkCoupon);

export type CouponInput = z.infer<typeof couponCreateSchema>;

export function parseCouponInput(
  body: unknown,
  partial = false,
): Partial<CouponInput> {
  const result = (partial ? couponUpdateSchema : couponCreateSchema).safeParse(
    body,
  );
  if (!result.success) {
    throw AppError.badRequest(
      result.error.issues[0]?.message ?? 'Confira os dados do cupom.',
    );
  }
  return result.data;
}

function serialize(coupon: CouponRow, uses: number) {
  return {
    ...coupon,
    discount_value: Number(coupon.discount_value),
    uses,
  };
}

async function usesByCoupon(ids: number[]) {
  if (!ids.length) return new Map<number, number>();
  const rows = await prisma.order.groupBy({
    by: ['coupon_id'],
    where: { coupon_id: { in: ids }, status: { in: COUNTED_ORDER_STATUSES } },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.coupon_id as number, r._count._all]));
}

export async function listCoupons() {
  const coupons = await prisma.coupon.findMany({
    orderBy: { created_at: 'desc' },
  });
  const uses = await usesByCoupon(coupons.map((c) => c.coupon_id));
  return coupons.map((c) => serialize(c, uses.get(c.coupon_id) ?? 0));
}

async function ensureCodeFree(code: string, ignoreId?: number) {
  const existing = await prisma.coupon.findUnique({ where: { code } });
  if (existing && existing.coupon_id !== ignoreId)
    throw AppError.conflict(`Já existe um cupom com o código ${code}.`);
}

export async function createCoupon(input: CouponInput, userId: number) {
  await ensureCodeFree(input.code);
  const coupon = await prisma.coupon.create({
    data: {
      code: input.code,
      description: input.description || null,
      discount_type: input.discount_type,
      discount_value: input.discount_value,
      max_discount_cents:
        input.discount_type === 'percent'
          ? (input.max_discount_cents ?? null)
          : null,
      min_order_cents: input.min_order_cents ?? 0,
      max_uses: input.max_uses ?? null,
      max_uses_per_user: input.max_uses_per_user ?? 1,
      starts_at: input.starts_at ?? null,
      expires_at: input.expires_at ?? null,
      is_active: input.is_active ?? true,
      created_by: userId,
    },
  });
  return serialize(coupon, 0);
}

export async function updateCoupon(id: number, input: Partial<CouponInput>) {
  const existing = await prisma.coupon.findUnique({ where: { coupon_id: id } });
  if (!existing) throw AppError.notFound('Cupom não encontrado.');
  const uses = (await usesByCoupon([id])).get(id) ?? 0;

  const changesRules =
    (input.code !== undefined && input.code !== existing.code) ||
    (input.discount_type !== undefined &&
      input.discount_type !== existing.discount_type);
  if (uses > 0 && changesRules) {
    throw AppError.conflict(
      'Este cupom já foi usado: o código e o tipo de desconto não podem mudar. Crie um novo cupom.',
    );
  }
  if (input.code) await ensureCodeFree(input.code, id);

  const type = input.discount_type ?? existing.discount_type;
  const value = input.discount_value ?? Number(existing.discount_value);
  if (type === 'percent' && (value < 1 || value > 90)) {
    throw AppError.badRequest('O percentual deve ficar entre 1% e 90%.');
  }

  const coupon = await prisma.coupon.update({
    where: { coupon_id: id },
    data: {
      code: input.code,
      description:
        input.description === undefined ? undefined : input.description || null,
      discount_type: input.discount_type,
      discount_value: input.discount_value,
      max_discount_cents: type === 'percent' ? input.max_discount_cents : null,
      min_order_cents: input.min_order_cents,
      max_uses: input.max_uses,
      max_uses_per_user: input.max_uses_per_user,
      starts_at: input.starts_at,
      expires_at: input.expires_at,
      is_active: input.is_active,
    },
  });
  return serialize(coupon, uses);
}

/** Exclui se nunca foi usado; se já foi, apenas desativa (preserva o histórico dos pedidos). */
export async function deleteCoupon(id: number) {
  const existing = await prisma.coupon.findUnique({ where: { coupon_id: id } });
  if (!existing) throw AppError.notFound('Cupom não encontrado.');
  const used = await prisma.order.count({ where: { coupon_id: id } });
  if (used > 0) {
    await prisma.coupon.update({
      where: { coupon_id: id },
      data: { is_active: false },
    });
    return { deleted: false, deactivated: true };
  }
  await prisma.coupon.delete({ where: { coupon_id: id } });
  return { deleted: true, deactivated: false };
}
