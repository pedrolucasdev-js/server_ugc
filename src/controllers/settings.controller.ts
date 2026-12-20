import { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  evaluateCoupon,
  normalizeCouponCode,
} from '../services/coupon.service.js';
import { createRateLimiter } from '../utils/rate-limit.js';

// Evita testar códigos de cupom em massa.
const couponCheckLimit = createRateLimiter(
  30,
  10 * 60 * 1000,
  'Muitas tentativas de cupom. Aguarde alguns minutos.',
);
import { SettingsRepository } from '../repositories/settings.repository.js';
import { prisma } from '../lib/prisma.js';
import { getAuthUser } from '../utils/auth.util.js';
import { AppError } from '../errors/app-error.js';
import { checkoutItemsSchema } from '../interfaces/order.interface.js';

const feeSettings = z.object({
  fee_amount_cents: z.number().int().min(0).max(99_999_999),
});

export class SettingsController {
  constructor(private readonly settingsRepository: SettingsRepository) {}

  private async requireAdmin(request: FastifyRequest) {
    const authUser = getAuthUser(request);
    if (!authUser?.user_id) throw AppError.unauthorized();

    const user = await prisma.user.findUnique({
      where: { user_id: authUser.user_id },
      select: { role: true, masterrole: true, status: true },
    });

    if (
      user?.status !== 'active' ||
      (!user.masterrole && user.role !== 'admin')
    ) {
      throw AppError.forbidden('Acesso restrito ao Master ou administrador.');
    }
    return authUser.user_id;
  }

  public getSettings = async (request: FastifyRequest, reply: FastifyReply) => {
    await this.requireAdmin(request);
    return reply.header('Cache-Control', 'no-store').send({
      success: true,
      data: await this.settingsRepository.getSettings(),
    });
  };

  // Taxa fixa em vigor: pública para o vendedor ver quanto o cliente vai pagar ao definir o preço.
  public getPublicFee = async (
    _request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    return reply.header('Cache-Control', 'no-store').send({
      success: true,
      data: {
        fee_amount_cents: await this.settingsRepository.getFixedFeeCents(),
      },
    });
  };

  public quoteCheckout = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const body = z
      .object({
        items: checkoutItemsSchema,
        coupon_code: z.string().trim().max(40).optional(),
      })
      .safeParse(request.body);
    if (!body.success)
      throw AppError.badRequest(
        'Confira os produtos e quantidades do carrinho.',
      );

    const quantities = new Map(
      body.data.items.map(({ product_id, quantity }) => [product_id, quantity]),
    );
    // Itens reservados pelo checkout não pago do próprio cliente contam como disponíveis:
    // ao gerar um checkout novo o antigo é encerrado e os itens voltam para ele.
    const viewer = getAuthUser(request);
    const ownPending = viewer
      ? await prisma.order.findMany({
          where: {
            buyer_id: viewer.user_id,
            status: 'pending',
            stripe_session_id: null,
          },
          select: { order_id: true },
        })
      : [];
    const products = await prisma.product.findMany({
      where: {
        item_id: { in: [...quantities.keys()] },
        OR: [
          { status: 'published' },
          ...(ownPending.length
            ? [
                {
                  status: 'reserved',
                  reserved_order_id: {
                    in: ownPending.map((order) => order.order_id),
                  },
                },
              ]
            : []),
        ],
      },
      select: { item_id: true, price: true },
    });
    if (products.length !== quantities.size)
      throw AppError.conflict('Há produtos indisponíveis no carrinho.');

    const subtotalCents = products.reduce(
      (sum, product) =>
        sum +
        Math.round(Number(product.price) * 100) *
          (quantities.get(product.item_id) ?? 0),
      0,
    );
    const feeCents =
      subtotalCents > 0 ? await this.settingsRepository.getFixedFeeCents() : 0;

    // Cupom: um erro no cupom não impede a cotação; o carrinho mostra o motivo.
    let discountCents = 0;
    let coupon: { code: string; description: string | null } | null = null;
    let couponError: string | null = null;
    const code = normalizeCouponCode(body.data.coupon_code);
    if (code) {
      const buyer = viewer;
      if (!buyer) {
        couponError = 'Entre na sua conta para usar cupons.';
      } else if (subtotalCents <= 0) {
        couponError = 'Cupons valem apenas para produtos pagos.';
      } else {
        try {
          couponCheckLimit(buyer.user_id);
          const result = await evaluateCoupon(
            code,
            buyer.user_id,
            subtotalCents,
          );
          discountCents = result.discountCents;
          coupon = {
            code: result.coupon.code,
            description: result.coupon.description,
          };
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          couponError = error.message;
        }
      }
    }

    return reply.header('Cache-Control', 'no-store').send({
      subtotal_cents: subtotalCents,
      fee_amount_cents: feeCents,
      discount_cents: discountCents,
      coupon,
      coupon_error: couponError,
      total_cents: subtotalCents + feeCents - discountCents,
    });
  };

  public updateSettings = async (
    request: FastifyRequest<{ Body: { fee_amount_cents: number } }>,
    reply: FastifyReply,
  ) => {
    const userId = await this.requireAdmin(request);
    const body = feeSettings.safeParse(request.body);
    if (!body.success)
      throw AppError.badRequest('Informe uma taxa válida em centavos.');

    return reply.send({
      success: true,
      message: 'Taxa da plataforma atualizada.',
      data: await this.settingsRepository.updateSettings(
        body.data.fee_amount_cents,
        userId,
      ),
    });
  };
}
