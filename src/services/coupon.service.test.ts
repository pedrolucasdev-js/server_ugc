import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  allocateDiscount,
  computeDiscountCents,
  evaluateCoupon,
  MIN_PRODUCTS_CENTS,
  parseCouponInput,
} from './coupon.service.js';

const percent = (value: number, max: number | null = null) => ({
  discount_type: 'percent',
  discount_value: new Prisma.Decimal(value),
  max_discount_cents: max,
  min_order_cents: 0,
});
const fixed = (value: number) => ({
  discount_type: 'fixed',
  discount_value: new Prisma.Decimal(value),
  max_discount_cents: null,
  min_order_cents: 0,
});

describe('cálculo do desconto', () => {
  it('percentual arredonda para baixo e respeita o teto', () => {
    expect(computeDiscountCents(percent(10), 10_001)).toBe(1000);
    expect(computeDiscountCents(percent(50, 2000), 10_000)).toBe(2000);
  });

  it('valor fixo nunca deixa os produtos abaixo do mínimo', () => {
    expect(computeDiscountCents(fixed(15), 10_000)).toBe(1500);
    expect(computeDiscountCents(fixed(500), 10_000)).toBe(
      10_000 - MIN_PRODUCTS_CENTS,
    );
    expect(computeDiscountCents(fixed(5), MIN_PRODUCTS_CENTS)).toBe(0);
  });

  it('divide o desconto entre os itens sem perder centavos', () => {
    const parts = allocateDiscount([3333, 3333, 3334], 1000);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(parts).toEqual([333, 333, 334]);
    expect(allocateDiscount([500, 1500], 0)).toEqual([0, 0]);
  });
});

describe('validação do cupom', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const base = {
    coupon_id: 7,
    code: 'NATAL10',
    description: null,
    discount_type: 'percent',
    discount_value: new Prisma.Decimal(10),
    max_discount_cents: null,
    min_order_cents: 0,
    max_uses: 2,
    max_uses_per_user: 1,
    starts_at: null,
    expires_at: null,
    is_active: true,
    created_by: 1,
    created_at: now,
    updated_at: now,
  };
  const findUnique = vi.fn();
  const count = vi.fn();
  const db = { coupon: { findUnique }, order: { count } } as never;

  beforeEach(() => {
    findUnique.mockReset().mockResolvedValue(base);
    count.mockReset().mockResolvedValue(0);
  });

  it('aceita o código sem diferenciar maiúsculas e calcula o desconto', async () => {
    const result = await evaluateCoupon(' natal10 ', 5, 20_000, db, now);
    expect(findUnique).toHaveBeenCalledWith({ where: { code: 'NATAL10' } });
    expect(result.discountCents).toBe(2000);
  });

  it('recusa cupom desativado, expirado, fora do mínimo, esgotado ou já usado', async () => {
    findUnique.mockResolvedValueOnce({ ...base, is_active: false });
    await expect(evaluateCoupon('NATAL10', 5, 20_000, db, now)).rejects.toThrow(
      /inválido/,
    );

    findUnique.mockResolvedValueOnce({
      ...base,
      expires_at: new Date('2026-12-01'),
    });
    await expect(evaluateCoupon('NATAL10', 5, 20_000, db, now)).rejects.toThrow(
      /expirou/,
    );

    findUnique.mockResolvedValueOnce({ ...base, min_order_cents: 50_000 });
    await expect(evaluateCoupon('NATAL10', 5, 20_000, db, now)).rejects.toThrow(
      /a partir de R\$ 500,00/,
    );

    count.mockResolvedValueOnce(2).mockResolvedValueOnce(0);
    await expect(evaluateCoupon('NATAL10', 5, 20_000, db, now)).rejects.toThrow(
      /esgotou/,
    );

    count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    await expect(evaluateCoupon('NATAL10', 5, 20_000, db, now)).rejects.toThrow(
      /já usou/,
    );
  });
});

describe('cadastro do cupom', () => {
  it('normaliza o código e valida o percentual', () => {
    expect(
      parseCouponInput({
        code: 'black-friday',
        discount_type: 'percent',
        discount_value: 20,
      }).code,
    ).toBe('BLACK-FRIDAY');
    expect(() =>
      parseCouponInput({
        code: 'X1',
        discount_type: 'percent',
        discount_value: 20,
      }),
    ).toThrow();
    expect(() =>
      parseCouponInput({
        code: 'TUDO',
        discount_type: 'percent',
        discount_value: 95,
      }),
    ).toThrow(/90%/);
  });

  it('edição parcial não preenche campos que não foram enviados', () => {
    expect(parseCouponInput({ is_active: false }, true)).toEqual({
      is_active: false,
    });
  });
});
