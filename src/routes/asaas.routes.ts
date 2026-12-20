import { timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  AsaasError,
  asaas,
  getAsaasApiKey,
  encryptionKey,
  encryptKey,
  decryptKey,
} from '../lib/asaas.js';
import {
  handleAsaasProposalEvent,
  type AsaasProposalEvent,
} from '../services/asaas-proposal-payment.service.js';
import { getAsaasSellerFinance } from '../services/asaas-seller-finance.js';
import { refundAsaasOrder } from '../services/asaas-order-refund.js';
import {
  getSellerWithdrawals,
  requestSellerWithdrawal,
  updateSellerPixKey,
} from '../services/seller-withdrawal.service.js';
import {
  validateAsaasOperation,
  type ValidationEvent,
} from '../services/asaas-transfer-validation.service.js';
import {
  getPlatformFinance,
  PERIODS,
  requireMaster,
  type Period,
} from '../services/platform-finance.service.js';
import { AppError } from '../errors/app-error.js';
import { prisma } from '../lib/prisma.js';
import { envConfig } from '../config/env.config.js';
import {
  cancelBuyerPendingOrders,
  checkoutMinutes,
} from '../services/checkout-expiry.service.js';
import { OrderRepository } from '../repositories/order.repository.js';
import { asaasSellerAccounts } from '../repositories/asaas-seller-account.repository.js';
import { checkoutItemsSchema } from '../interfaces/order.interface.js';
import { getAuthUser } from '../utils/auth.util.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const digits = (pattern: RegExp) =>
  z
    .string()
    .transform((value) => value.replace(/[.()/\s-]/g, ''))
    .pipe(z.string().regex(pattern));
const registration = z
  .strictObject({
    name: text(150),
    cpfCnpj: digits(/^(\d{11}|\d{14})$/),
    birthDate: z.iso.date().optional(),
    companyType: z
      .enum(['MEI', 'LIMITED', 'INDIVIDUAL', 'ASSOCIATION'])
      .optional(),
    mobilePhone: digits(/^\d{11}$/),
    incomeValue: z.number().positive(),
    address: text(150),
    addressNumber: text(30),
    complement: text(100).optional(),
    province: text(100),
    postalCode: digits(/^\d{8}$/),
  })
  .refine((value) =>
    value.cpfCnpj.length === 11
      ? Boolean(value.birthDate && !value.companyType)
      : Boolean(value.companyType && !value.birthDate),
  );

interface AsaasDocument {
  id: string;
  type: string;
  status: string;
  description: string;
  onboardingUrl?: string | null;
}

async function getDocuments(key: string) {
  const result = await asaas<{ data: AsaasDocument[] }>(
    '/myAccount/documents',
    key,
  );
  return result.data;
}

function canUploadDocument(document: AsaasDocument) {
  const requiresAsaas =
    /acesse (?:nosso|o) aplicativo|link de onboarding/i.test(
      document.description ?? '',
    );
  return (
    !document.onboardingUrl &&
    !requiresAsaas &&
    ['NOT_SENT', 'REJECTED', 'PENDING'].includes(document.status)
  );
}

function onboardingLink(raw: string | null | undefined) {
  if (!raw) return null;
  const url = URL.parse(raw);
  if (!url || url.protocol !== 'https:' || url.username || url.password)
    return null;
  return url.hostname === 'asaas.com' || url.hostname.endsWith('.asaas.com')
    ? url.href
    : null;
}

export const asaasRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.routeOptions.url?.endsWith('/webhook') !== true)
      await request.jwtVerify();
  });

  fastify.post('/checkout', { bodyLimit: 16384 }, async (request) => {
    const buyerId = getAuthUser(request)?.user_id;
    if (!buyerId) throw AppError.unauthorized();
    const key = getAsaasApiKey();
    if (!key) {
      const variable =
        process.env.ASAAS_ENV === 'sandbox'
          ? 'ASAAS_SANDBOX_API_KEY'
          : 'ASAAS_API_KEY';
      throw new AppError(
        `Configure ${variable} para iniciar o checkout Asaas.`,
        503,
      );
    }
    const webhook = URL.parse(process.env.ASAAS_WEBHOOK_URL?.trim() || '');
    if (
      !process.env.ASAAS_WEBHOOK_TOKEN ||
      webhook?.protocol !== 'https:' ||
      webhook.pathname !== '/api/asaas/webhook'
    ) {
      throw new AppError(
        'O checkout Asaas precisa de um webhook configurado pela plataforma.',
        503,
      );
    }
    const callbackBase = URL.parse(
      process.env.ASAAS_CHECKOUT_CLIENT_URL?.trim() || envConfig.clientUrl,
    );
    if (callbackBase?.protocol !== 'https:') {
      throw new AppError(
        'Configure ASAAS_CHECKOUT_CLIENT_URL com o endereço HTTPS da loja para usar o checkout Asaas.',
        503,
      );
    }
    const body = z
      .object({
        items: checkoutItemsSchema,
        expected_total_cents: z.number().int().positive().optional(),
        coupon_code: z.string().trim().max(40).optional(),
      })
      .safeParse(request.body);
    if (!body.success)
      throw AppError.badRequest(
        'Confira os produtos e quantidades do carrinho.',
      );
    // Checkout anterior do mesmo cliente com estes itens (ex.: fechou a aba e voltou):
    // encerra o antigo no Asaas e devolve os itens antes de gerar um novo.
    await cancelBuyerPendingOrders(buyerId, {
      productIds: body.data.items.map((item) => item.product_id),
    });
    const products = await prisma.product.findMany({
      where: {
        item_id: { in: body.data.items.map((item) => item.product_id) },
        status: 'published',
      },
    });
    if (products.length !== body.data.items.length)
      throw AppError.badRequest('Há produtos indisponíveis no carrinho.');
    if (!products.some((product) => Number(product.price) > 0))
      throw AppError.conflict('Use a opção de concluir pedido grátis.');
    const sellers = new Set(products.map((product) => product.creator_id));
    if (sellers.size !== 1)
      throw AppError.conflict('Finalize uma compra por vendedor.');
    const [seller] = sellers;
    const wallet = seller
      ? await asaasSellerAccounts().findUnique({ where: { user_id: seller } })
      : null;
    if (seller && (!wallet?.wallet_id || !wallet.encrypted_key)) {
      throw AppError.conflict(
        process.env.ASAAS_ENV === 'sandbox'
          ? 'O vendedor precisa configurar a conta Asaas Sandbox em Perfil > Conta de recebimento para testar este pagamento.'
          : 'O vendedor precisa concluir o cadastro no Asaas para receber pagamentos.',
      );
    }
    if (wallet?.encrypted_key) {
      const status = await asaas<{ general: string }>(
        '/myAccount/status',
        decryptKey(wallet.encrypted_key),
      );
      if (status.general !== 'APPROVED')
        throw AppError.conflict(
          'A conta Asaas do vendedor ainda está em verificação.',
        );
    }
    const successUrl = new URL('/client/pedidos', callbackBase);
    const repository = new OrderRepository();
    const order = await repository.createOrder(buyerId, body.data, {
      asaasPending: true,
      expectedTotalCents: body.data.expected_total_cents,
      couponCode: body.data.coupon_code || undefined,
    });
    const total = order.total_price;
    const subtotalCents =
      Math.round(total * 100) - Math.round((order.platform_fee ?? 0) * 100);
    // Asaas distributes the net payment after processing fees.
    const sellerPercent = Math.max(
      0.0001,
      Math.round((subtotalCents / Math.round(total * 100)) * 1_000_000) /
        10_000,
    );
    successUrl.searchParams.set('asaas_order', String(order.order_id));
    // Voltar do Asaas sem pagar (cancelar/expirar) libera os itens na hora.
    const cancelUrl = new URL(
      `/client/carrinho?canceled=true&asaas_order=${order.order_id}`,
      callbackBase,
    ).href;
    const checkout = await asaas<{ id: string }>('/checkouts', key, {
      billingTypes: ['PIX', 'CREDIT_CARD'],
      chargeTypes: ['DETACHED'],
      minutesToExpire: checkoutMinutes(),
      callback: {
        successUrl: successUrl.href,
        cancelUrl,
        expiredUrl: cancelUrl,
      },
      externalReference: order.transaction_code,
      items: [
        {
          name: order.discount_amount
            ? 'Produtos do pedido (com cupom de desconto)'
            : 'Produtos do pedido',
          quantity: 1,
          value: subtotalCents / 100,
        },
        ...(order.platform_fee
          ? [
              {
                name: 'Taxa da plataforma',
                quantity: 1,
                value: order.platform_fee,
              },
            ]
          : []),
      ],
      ...(wallet?.wallet_id
        ? {
            splits: [
              { walletId: wallet.wallet_id, percentageValue: sellerPercent },
            ],
          }
        : {}),
    }).catch(async (error) => {
      // Sem checkout o cliente não recebe link para pagar: devolve os itens à loja na hora,
      // qualquer que seja o erro (antes só alguns códigos liberavam e o item ficava preso).
      await repository.settleReservedOrder(order.order_id, 'cancelled');
      throw error;
    });
    if (!checkout?.id || !/^[\w-]{1,100}$/.test(checkout.id)) {
      await repository.settleReservedOrder(order.order_id, 'cancelled');
      throw new AppError('O Asaas não retornou um checkout válido.', 502);
    }
    await prisma.order.update({
      where: { order_id: order.order_id },
      data: { asaas_checkout_id: checkout.id },
    });
    const origin =
      process.env.ASAAS_ENV === 'sandbox'
        ? 'https://sandbox.asaas.com'
        : 'https://www.asaas.com';
    return {
      url:
        origin + '/checkoutSession/show?id=' + encodeURIComponent(checkout.id),
    };
  });

  fastify.post('/webhook', { bodyLimit: 262144 }, async (request) => {
    const token = process.env.ASAAS_WEBHOOK_TOKEN;
    const supplied = request.headers['asaas-access-token'];
    if (
      !token ||
      typeof supplied !== 'string' ||
      Buffer.byteLength(token) !== Buffer.byteLength(supplied) ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(supplied))
    )
      throw AppError.unauthorized();
    const event = request.body as
      | (AsaasProposalEvent & {
          payment?: { externalReference?: string };
        })
      | null;
    if (event && (await handleAsaasProposalEvent(event)))
      return { received: true };
    const checkoutId = event?.checkout?.id ?? event?.payment?.checkoutSession;
    if (
      event?.event === 'PAYMENT_REFUNDED' ||
      event?.event === 'PAYMENT_CHARGEBACK_REQUESTED'
    ) {
      const reference = event.payment?.externalReference;
      const validCheckout =
        typeof checkoutId === 'string' && /^[\w-]{1,100}$/.test(checkoutId);
      const validReference =
        typeof reference === 'string' &&
        reference.length > 0 &&
        reference.length <= 100;
      if (!validCheckout && !validReference) return { received: true };
      const refunded = event.event === 'PAYMENT_REFUNDED';
      const value = event.payment?.value;
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
        return { received: true };
      const where = {
        asaas_checkout_id: validCheckout ? checkoutId : { not: null },
        ...(validReference ? { transaction_code: reference } : {}),
        total_price: value,
        status: {
          in: ['pending', 'completed', 'refund_pending', 'payment_disputed'],
        },
      };
      await prisma.order.updateMany({
        where,
        data: refunded
          ? { status: 'refunded', refunded_at: new Date() }
          : { status: 'payment_disputed' },
      });
      return { received: true };
    }
    if (typeof checkoutId !== 'string' || !/^[\w-]{1,100}$/.test(checkoutId))
      return { received: true };
    const paid =
      event?.event === 'CHECKOUT_PAID' && event.checkout?.status === 'PAID';
    const cancelled =
      event?.event === 'CHECKOUT_EXPIRED' ||
      event?.event === 'CHECKOUT_CANCELED';
    if (paid || cancelled) {
      const order = await prisma.order.findFirst({
        where: { asaas_checkout_id: checkoutId },
        select: { order_id: true, status: true },
      });
      const repository = new OrderRepository();
      if (order?.status === 'pending')
        await repository.settleReservedOrder(
          order.order_id,
          paid ? 'completed' : 'cancelled',
        );
      // Pago depois de o pedido ter expirado: reativa ou avisa o master para reembolsar.
      else if (order?.status === 'cancelled' && paid)
        await repository.recoverLatePayment(order.order_id);
    }
    return { received: true };
  });

  // Validação de saque (Integrações > Mecanismos de segurança no Asaas). Substitui a aprovação
  // manual por SMS/app: o Asaas pergunta aqui antes de cada operação e só aprovamos o que a
  // plataforma registrou.
  fastify.post(
    '/transfer-validation/webhook',
    { bodyLimit: 65536 },
    async (request, reply) => {
      const token = process.env.ASAAS_TRANSFER_VALIDATION_TOKEN;
      const supplied = request.headers['asaas-access-token'];
      if (
        !token ||
        token.length < 32 ||
        typeof supplied !== 'string' ||
        Buffer.byteLength(token) !== Buffer.byteLength(supplied) ||
        !timingSafeEqual(Buffer.from(token), Buffer.from(supplied))
      ) {
        request.log.warn(
          'Validação de saque Asaas com token ausente ou inválido.',
        );
        throw AppError.unauthorized();
      }
      const event = request.body as ValidationEvent | null;
      let decision;
      try {
        decision = await validateAsaasOperation(event);
      } catch (error) {
        request.log.error(
          { err: error },
          'Falha ao validar operação do Asaas; recusando por segurança.',
        );
        decision = {
          status: 'REFUSED' as const,
          refuseReason: 'Não foi possível conferir a operação.',
        };
      }
      request.log.info(
        {
          asaasValidation: {
            type: event?.type,
            id: event?.transfer?.id ?? event?.paymentSplit?.id,
            status: decision.status,
          },
        },
        'Validação de saque Asaas',
      );
      return reply.code(200).send(decision);
    },
  );

  // O comprador voltou do Asaas sem pagar: encerra o checkout e devolve os itens à loja.
  fastify.post<{ Params: { orderId: string } }>(
    '/orders/:orderId/cancel',
    { bodyLimit: 1024 },
    async (request) => {
      const buyerId = getAuthUser(request)?.user_id;
      if (!buyerId) throw AppError.unauthorized();
      const orderId = Number(request.params.orderId);
      if (!Number.isSafeInteger(orderId) || orderId <= 0)
        throw AppError.badRequest('Pedido inválido.');
      const cancelled = await cancelBuyerPendingOrders(buyerId, { orderId });
      return { success: true, data: { cancelled: cancelled > 0 } };
    },
  );

  fastify.post('/refund', { bodyLimit: 8192 }, async (request) => {
    const buyerId = getAuthUser(request)?.user_id;
    if (!buyerId) throw AppError.unauthorized();
    const input = z
      .strictObject({
        order_id: z.number().int().positive().max(2147483647),
        reason: text(1000),
      })
      .safeParse(request.body);
    if (!input.success)
      throw AppError.badRequest('Confira o pedido e o motivo do reembolso.');
    const data = await refundAsaasOrder(
      input.data.order_id,
      buyerId,
      input.data.reason,
    );
    return { success: true, message: 'Status de reembolso atualizado.', data };
  });

  async function sellerFrom(claims: unknown) {
    const { user_id, sub } = claims as { user_id?: number; sub?: string };
    const userId = Number(user_id ?? sub);
    if (!Number.isSafeInteger(userId) || userId <= 0)
      throw AppError.unauthorized();
    const seller = await prisma.user.findUnique({
      where: { user_id: userId },
      select: { user_id: true, email: true, role: true, status: true },
    });
    if (
      !seller ||
      seller.status !== 'active' ||
      !['creator', 'admin'].includes(seller.role)
    )
      throw AppError.forbidden();
    return seller;
  }

  fastify.get('/seller-account', async (request) => {
    const seller = await sellerFrom(request.user);
    const account = await asaasSellerAccounts().findUnique({
      where: { user_id: seller.user_id },
    });
    if (!account) return { state: 'unconfigured' };
    if (!account.encrypted_key || !account.provisioned_at) {
      return {
        state:
          Date.now() - account.requested_at.getTime() < 30_000
            ? 'initializing'
            : 'needs_support',
      };
    }
    if (Date.now() - account.provisioned_at.getTime() < 15_000)
      return { state: 'initializing' };

    const key = decryptKey(account.encrypted_key);
    const status = await asaas<{
      general: string;
      bankAccountInfo: string;
      documentation: string;
    }>('/myAccount/status', key);
    const documents = ['PENDING', 'REJECTED'].includes(status.documentation)
      ? await getDocuments(key)
      : [];
    return {
      state: status.general === 'APPROVED' ? 'approved' : 'pending',
      bankStatus: status.bankAccountInfo,
      documents: documents
        .filter((document) => document.status !== 'APPROVED')
        .map((document) => ({
          id: document.id,
          type: document.type,
          status: document.status,
          description: document.description,
          onboardingUrl: onboardingLink(document.onboardingUrl),
          upload: canUploadDocument(document),
        })),
    };
  });

  fastify.get('/seller-finance', async (request) => {
    const seller = await sellerFrom(request.user);
    return getAsaasSellerFinance(seller.user_id);
  });

  fastify.get('/withdrawals', async (request) => {
    const seller = await sellerFrom(request.user);
    return getSellerWithdrawals(seller.user_id);
  });

  fastify.post('/withdrawals', { bodyLimit: 2048 }, async (request, reply) => {
    const seller = await sellerFrom(request.user);
    const input = z
      .strictObject({
        value_cents: z.number().int().positive().max(100_000_000),
        password: z.string().min(1).max(200),
        destination: z.enum(['pix_key', 'account_holder']).default('pix_key'),
      })
      .safeParse(request.body);
    if (!input.success)
      throw AppError.badRequest(
        'Informe o valor do saque, o destino e a sua senha.',
      );
    const data = await requestSellerWithdrawal(
      seller.user_id,
      {
        valueCents: input.data.value_cents,
        password: input.data.password,
        destination: input.data.destination,
      },
      request.ip,
    );
    return reply.code(201).send({ success: true, data });
  });

  fastify.put('/withdrawals/pix-key', { bodyLimit: 2048 }, async (request) => {
    const seller = await sellerFrom(request.user);
    const input = z
      .strictObject({
        pix_key: z.string().trim().min(1).max(100),
        password: z.string().min(1).max(200),
      })
      .safeParse(request.body);
    if (!input.success)
      throw AppError.badRequest('Informe a chave Pix e a sua senha.');
    const data = await updateSellerPixKey(seller.user_id, {
      pixKey: input.data.pix_key,
      password: input.data.password,
    });
    return { success: true, data };
  });

  fastify.get<{ Querystring: { period?: string } }>(
    '/platform-finance',
    async (request) => {
      const userId = getAuthUser(request)?.user_id;
      if (!userId) throw AppError.unauthorized();
      await requireMaster(userId);
      const period = (request.query.period ?? '30d') as Period;
      if (!(period in PERIODS)) throw AppError.badRequest('Período inválido.');
      return getPlatformFinance(period);
    },
  );

  fastify.post(
    '/seller-account',
    { bodyLimit: 8192 },
    async (request, reply) => {
      const seller = await sellerFrom(request.user);
      const parsed = registration.safeParse(request.body);
      if (!parsed.success)
        throw AppError.badRequest(
          'Confira os dados do titular, documento, celular, renda e endereço.',
        );
      const parentKey = getAsaasApiKey();
      if (!parentKey)
        throw new AppError(
          'O cadastro Asaas precisa ser configurado pela plataforma.',
          503,
        );
      const key = encryptionKey();
      const parent = await asaas<{ cpfCnpj?: string }>(
        '/myAccount/commercialInfo/',
        parentKey,
      );
      if (parent?.cpfCnpj?.replace(/\D/g, '').length === 11) {
        throw new AppError(
          'A conta principal do Asaas está cadastrada com CPF. A plataforma precisa de uma conta Asaas de pessoa jurídica (CNPJ) para criar contas de vendedores.',
          503,
        );
      }
      const where = { user_id: seller.user_id };
      const accounts = asaasSellerAccounts();
      try {
        await accounts.create({ data: where });
      } catch (error) {
        if ((error as { code?: string }).code === 'P2002')
          return reply.code(409).send({
            message:
              'Já existe um cadastro Asaas iniciado para este perfil. Atualize o status.',
          });
        throw error;
      }
      let account;
      try {
        account = await asaas<{ id: string; walletId: string; apiKey: string }>(
          '/accounts',
          parentKey,
          {
            ...parsed.data,
            email: seller.email,
          },
        );
      } catch (error) {
        if (
          error instanceof AsaasError &&
          [400, 401, 403, 422, 429].includes(error.providerStatus)
        ) {
          await accounts.delete({ where });
        }
        throw error;
      }
      if (!account?.id || !account.walletId || !account.apiKey) {
        throw new AppError(
          'O Asaas não confirmou todos os dados da subconta. Entre em contato com o suporte da plataforma.',
          502,
        );
      }
      await accounts.update({
        where,
        data: {
          account_id: account.id,
          wallet_id: account.walletId,
          encrypted_key: encryptKey(account.apiKey, key),
          provisioned_at: new Date(),
        },
      });
      return reply.code(201).send({ state: 'initializing' });
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/seller-account/documents/:id',
    async (request) => {
      const seller = await sellerFrom(request.user);
      const account = await asaasSellerAccounts().findUnique({
        where: { user_id: seller.user_id },
      });
      if (!account?.encrypted_key)
        throw AppError.notFound('Conta de recebimento não encontrada.');
      const key = decryptKey(account.encrypted_key);
      const document = (await getDocuments(key)).find(
        (item) => item.id === request.params.id,
      );
      if (!document || !canUploadDocument(document)) {
        throw AppError.badRequest(
          'Este documento não está disponível para envio pelo painel.',
        );
      }
      const file = await request.file({
        limits: { files: 1, parts: 1, fileSize: 5 * 1024 * 1024 },
      });
      if (!file)
        throw AppError.badRequest('Selecione um documento para enviar.');
      const buffer = await file.toBuffer();
      if (
        !buffer.length ||
        file.file.truncated ||
        !['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimetype)
      ) {
        throw AppError.badRequest('Envie um PDF, JPG ou PNG de até 5 MB.');
      }
      const form = new FormData();
      form.set(
        'documentFile',
        new Blob([Uint8Array.from(buffer)], { type: file.mimetype }),
        file.filename,
      );
      await asaas(
        '/myAccount/documents/' + encodeURIComponent(document.id),
        key,
        form,
      );
      return { success: true };
    },
  );
};
