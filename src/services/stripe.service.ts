import { setTimeout as delay } from 'node:timers/promises';
import Stripe from 'stripe';
import { confirmProposalPayment } from './proposal-payment.service.js';
import { getStripe } from '../lib/stripe.js';
import { prisma } from '../lib/prisma.js';
import { envConfig } from '../config/env.config.js';
import { OrderRepository } from '../repositories/order.repository.js';
import {
  checkoutItemsSchema,
  ICreateStripeCheckoutDTO,
  IOrder,
  IRefundOrderDTO,
} from '../interfaces/order.interface.js';
import { AppError } from '../errors/app-error.js';
import { settingsRepository } from '../repositories/settings.repository.js';

function getPaidOrderAmounts(session: Stripe.Checkout.Session) {
  const totalCents = session.amount_total;
  if (totalCents === null || session.currency !== 'brl') {
    throw AppError.badRequest(
      'A sessão Stripe não possui um total válido em reais.',
    );
  }
  const storedFee = session.metadata?.platform_fee_cents;
  // Sessions opened before the migration included 2.5% in the paid total.
  const feeCents =
    storedFee === undefined
      ? totalCents - Math.round(totalCents / 1.025)
      : Number(storedFee);
  if (
    !Number.isSafeInteger(feeCents) ||
    feeCents < 0 ||
    feeCents > totalCents
  ) {
    throw AppError.badRequest(
      'A sessão Stripe possui uma taxa de plataforma inválida.',
    );
  }
  const storedPrices = session.metadata?.unit_prices_cents;
  const unitPrices = storedPrices
    ? new Map<number, number>(JSON.parse(storedPrices))
    : undefined;
  return { totalCents, feeCents, unitPrices };
}

export class StripeService {
  constructor(private readonly orderRepository: OrderRepository) {}
  public async createCheckoutSession(
    buyerId: number,
    dto: ICreateStripeCheckoutDTO,
  ): Promise<{ url: string | null; sessionId: string }> {
    if (!buyerId || buyerId <= 0) {
      throw AppError.unauthorized(
        'Usuário não autenticado para iniciar o pagamento.',
      );
    }

    const items = checkoutItemsSchema.safeParse(dto?.items);
    if (!items.success)
      throw AppError.badRequest(
        'Confira os produtos e quantidades do carrinho.',
      );

    const buyer = await prisma.user.findUnique({
      where: { user_id: buyerId },
      select: { user_id: true, username: true, email: true },
    });

    if (!buyer) {
      throw AppError.unauthorized(
        'Sua sessão expirou ou o usuário não foi encontrado no banco de dados. Por favor, faça logout e login novamente para renovar seu acesso.',
      );
    }

    const productIds = items.data.map((item) => item.product_id);
    const dbProducts = await prisma.product.findMany({
      where: { item_id: { in: productIds }, status: 'published' },
    });

    if (dbProducts.length !== productIds.length) {
      throw AppError.badRequest(
        'Nenhum produto válido encontrado para compra.',
      );
    }

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
    const validItems: Array<{ product_id: number; quantity: number }> = [];
    const unitPrices = new Map<number, number>();

    for (const item of items.data) {
      const prod = dbProducts.find((p) => p.item_id === item.product_id);
      if (!prod) continue;

      const qty = Math.max(1, item.quantity || 1);
      const unitPriceCents = Math.round(Number(prod.price) * 100);

      if (unitPriceCents <= 0) {
        throw AppError.badRequest(
          `O produto "${prod.title}" não possui um preço válido.`,
        );
      }

      validItems.push({
        product_id: prod.item_id,
        quantity: qty,
      });
      unitPrices.set(prod.item_id, unitPriceCents);

      const prodImage = prod.thumbnail_url || prod.image_front_url || null;
      const images: string[] = [];
      if (
        prodImage &&
        (prodImage.startsWith('https://') || prodImage.startsWith('http://'))
      ) {
        images.push(prodImage);
      }

      lineItems.push({
        price_data: {
          currency: 'brl',
          product_data: {
            name: prod.title,
            description: `Ativo Digital (${prod.asset_type.toUpperCase()}) - ID #${prod.item_id}`,
            images: images.length > 0 ? images : undefined,
          },
          unit_amount: unitPriceCents,
        },
        quantity: qty,
      });
    }

    if (lineItems.length === 0) {
      throw AppError.badRequest(
        'Nenhum item válido para processamento no Stripe.',
      );
    }

    const platformFeeCents = await settingsRepository.getFixedFeeCents();
    if (platformFeeCents > 0) {
      lineItems.push({
        price_data: {
          currency: 'brl',
          product_data: {
            name: 'Taxa de Serviço da Plataforma',
            description: 'Processamento e infraestrutura segura do marketplace',
          },
          unit_amount: platformFeeCents,
        },
        quantity: 1,
      });
    }

    const successUrl =
      dto.success_url ||
      `${envConfig.clientUrl}/client/pedidos?session_id={CHECKOUT_SESSION_ID}&success=true`;
    const cancelUrl =
      dto.cancel_url || `${envConfig.clientUrl}/client/carrinho?canceled=true`;
    const clientOrigin = new URL(envConfig.clientUrl).origin;
    if (
      [successUrl, cancelUrl].some(
        (value) => URL.parse(value)?.origin !== clientOrigin,
      )
    ) {
      throw AppError.badRequest(
        'O redirecionamento do pagamento deve apontar para a loja.',
      );
    }

    const sellerIds = new Set(dbProducts.map((product) => product.creator_id));
    if (sellerIds.size > 1) {
      throw AppError.conflict(
        'Finalize uma compra por vendedor para garantir o repasse.',
      );
    }

    const [sellerId] = sellerIds;
    let paymentIntentData:
      Stripe.Checkout.SessionCreateParams.PaymentIntentData | undefined;
    if (sellerId != null) {
      const seller = await prisma.user.findUnique({
        where: { user_id: sellerId },
        select: { stripe_account_id: true },
      });
      if (!seller?.stripe_account_id) {
        throw AppError.conflict(
          'O vendedor precisa cadastrar a conta de recebimento.',
        );
      }

      const account = await getStripe().accounts.retrieve(
        seller.stripe_account_id,
      );
      if (
        account.capabilities?.transfers !== 'active' ||
        !account.payouts_enabled
      ) {
        throw AppError.conflict(
          'A conta do vendedor ainda precisa ser habilitada para receber repasses.',
        );
      }

      paymentIntentData = {
        application_fee_amount: platformFeeCents || undefined,
        transfer_data: { destination: account.id },
      };
    }

    const stripe = getStripe();
    const expectedTotalCents = [...unitPrices.values()].reduce(
      (sum, price) => sum + price,
      platformFeeCents,
    );
    const order = await this.orderRepository.createOrder(
      buyerId,
      { items: validItems },
      {
        stripePending: true,
        expectedTotalCents,
      },
    );
    const session = await stripe.checkout.sessions
      .create(
        {
          line_items: lineItems,
          mode: 'payment',
          customer_email: buyer.email,
          client_reference_id: String(buyerId),
          success_url: successUrl,
          cancel_url: cancelUrl,
          payment_intent_data: paymentIntentData,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          metadata: {
            order_id: String(order.order_id),
            buyer_id: String(buyerId),
            buyer_username: buyer.username,
            items_json: JSON.stringify(validItems),
            platform_fee_cents: String(platformFeeCents),
            unit_prices_cents: JSON.stringify([...unitPrices]),
          },
        },
        { idempotencyKey: `exclusive-order-${order.order_id}` },
      )
      .catch(async (error) => {
        if (
          error?.type === 'StripeInvalidRequestError' ||
          error?.type === 'StripeAuthenticationError'
        ) {
          await this.orderRepository.settleReservedOrder(
            order.order_id,
            'cancelled',
          );
        }
        throw error;
      });
    await prisma.order.update({
      where: { order_id: order.order_id },
      data: { stripe_session_id: session.id },
    });

    return {
      url: session.url,
      sessionId: session.id,
    };
  }

  /**
   * Verifica a sessão de checkout no Stripe após redirecionamento
   * e cria o pedido no banco de dados se já pago
   */
  public async verifySessionAndCreateOrder(
    sessionId: string,
    authenticatedBuyer: number,
  ): Promise<IOrder> {
    if (!sessionId) {
      throw AppError.badRequest('ID da sessão do Stripe não informado.');
    }

    // Verifica se pedido já foi criado para esta sessão (idempotência)
    const existingOrder =
      await this.orderRepository.findOrderByStripeSession(sessionId);
    if (existingOrder) {
      if (existingOrder.buyer_id !== authenticatedBuyer)
        throw AppError.forbidden();
      if (existingOrder.status !== 'pending') return existingOrder;
    }

    const session = await getStripe().checkout.sessions.retrieve(sessionId, {
      expand: ['payment_intent'],
    });

    if (session.payment_status !== 'paid') {
      throw AppError.badRequest(
        'O pagamento desta sessão ainda não foi concluído no Stripe.',
      );
    }

    const buyerId = Number(
      session.metadata?.buyer_id || session.client_reference_id,
    );
    if (!buyerId) {
      throw AppError.badRequest(
        'Não foi possível identificar o comprador na sessão do Stripe.',
      );
    }
    if (buyerId !== authenticatedBuyer) throw AppError.forbidden();

    const itemsJson = session.metadata?.items_json;
    if (!itemsJson) {
      throw AppError.badRequest(
        'Itens do pedido não encontrados nos metadados da sessão.',
      );
    }

    let items: Array<{ product_id: number; quantity: number }> = [];
    try {
      items = JSON.parse(itemsJson);
    } catch {
      throw AppError.badRequest('Erro ao decodificar os itens do pedido.');
    }

    const paymentIntentId =
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id || null;

    if (existingOrder) {
      if (
        session.amount_total !== Math.round(existingOrder.total_price * 100) ||
        session.currency !== 'brl'
      ) {
        throw AppError.conflict(
          'O valor confirmado não corresponde ao pedido.',
        );
      }
      const confirmed = await this.orderRepository.settleReservedOrder(
        existingOrder.order_id,
        'completed',
        paymentIntentId ?? undefined,
      );
      if (!confirmed) throw AppError.notFound('Pedido não encontrado.');
      return confirmed;
    }

    // Cria o pedido oficial no banco de dados e notifica criadores
    const order = await this.orderRepository.createOrder(
      buyerId,
      { items },
      {
        stripeSessionId: session.id,
        stripePaymentIntentId: paymentIntentId || undefined,
        ...getPaidOrderAmounts(session),
      },
    );

    return order;
  }

  /**
   * Processa o reembolso de um pedido via Stripe
   */
  public async refundOrder(
    userId: number,
    userRole: string,
    dto: IRefundOrderDTO,
  ): Promise<IOrder> {
    if (
      !Number.isSafeInteger(dto?.order_id) ||
      dto.order_id <= 0 ||
      dto.order_id > 2147483647 ||
      (dto.reason !== undefined &&
        (typeof dto.reason !== 'string' || dto.reason.length > 1000))
    ) {
      throw AppError.badRequest('Confira o pedido e o motivo do reembolso.');
    }
    const order = await this.orderRepository.findOrderById(dto.order_id);
    if (!order) {
      throw AppError.notFound('Pedido não encontrado.');
    }

    // Apenas o próprio comprador ou um administrador pode solicitar/executar reembolso
    if (order.buyer_id !== userId && userRole !== 'admin') {
      throw AppError.forbidden(
        'Você não tem permissão para solicitar reembolso deste pedido.',
      );
    }

    if (order.status === 'refunded') return order;
    if (
      !['completed', 'refund_pending'].includes(order.status) ||
      order.asaas_checkout_id ||
      (!order.stripe_session_id && !order.stripe_payment_intent_id)
    ) {
      throw AppError.conflict(
        'O pedido não está elegível para reembolso pelo Stripe.',
      );
    }

    // Se o comprador já baixou o arquivo 3D, renuncia ao direito ao reembolso
    if (order.downloaded_at || order.items?.some((it) => it.downloaded_at)) {
      throw AppError.forbidden(
        'Reembolso não permitido: os arquivos 3D deste pedido já foram baixados e consumidos pelo comprador.',
      );
    }

    let paymentIntentId = order.stripe_payment_intent_id;

    // Se não tiver o payment_intent_id direto, tenta obter a partir da sessão
    if (!paymentIntentId && order.stripe_session_id) {
      try {
        const session = await getStripe().checkout.sessions.retrieve(
          order.stripe_session_id,
        );
        if (session.payment_intent) {
          paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent.id;
        }
      } catch {
        /* O estorno exige identificar a cobrança original. */
      }
    }

    if (!paymentIntentId)
      throw AppError.conflict(
        'A cobrança precisa ser conferida pelo suporte da loja.',
      );

    const where = { order_id: order.order_id, status: 'refund_pending' };
    const reason =
      order.refund_reason ||
      dto.reason?.trim() ||
      'Reembolso solicitado pelo cliente';
    const stripe = getStripe();
    if (order.status === 'completed') {
      const claim = await prisma.order.updateMany({
        where: {
          order_id: order.order_id,
          status: 'completed',
          downloaded_at: null,
          items: { none: { downloaded_at: { not: null } } },
        },
        data: { status: 'refund_pending', refund_reason: reason },
      });
      if (!claim.count)
        throw AppError.conflict(
          'O pedido mudou. Consulte o status em Meus Pedidos.',
        );
    }

    const refund = await stripe.refunds
      .create(
        {
          payment_intent: paymentIntentId,
          reason: 'requested_by_customer',
        },
        { idempotencyKey: `marketplace-order-refund-${order.order_id}` },
      )
      .catch(() => null);

    if (refund?.status === 'succeeded') {
      await prisma.order.updateMany({
        where,
        data: { status: 'refunded', refunded_at: new Date() },
      });
    } else if (refund && ['failed', 'canceled'].includes(refund.status ?? '')) {
      await prisma.order.updateMany({
        where,
        data: { status: 'completed', refund_reason: null },
      });
      throw AppError.conflict(
        'O Stripe não concluiu o reembolso. Consulte o suporte da loja.',
      );
    }
    const updated = await this.orderRepository.findOrderById(order.order_id);
    if (!updated) throw AppError.notFound('Pedido não encontrado.');
    return updated;
  }

  /**
   * Tratador de eventos Webhook da Stripe (para confirmações assíncronas)
   */
  public async handleWebhook(
    payload: unknown,
    signature?: string,
  ): Promise<{ received: boolean }> {
    if (
      !envConfig.stripeWebhookSecret ||
      !signature ||
      typeof payload !== 'string'
    ) {
      throw AppError.badRequest('Assinatura Stripe obrigatória.');
    }

    let event;
    try {
      event = getStripe().webhooks.constructEvent(
        payload,
        signature,
        envConfig.stripeWebhookSecret,
      );
    } catch {
      throw AppError.badRequest('Assinatura Stripe inválida.');
    }

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        if (session.metadata?.proposal_id) {
          await confirmProposalPayment(session);
          break;
        }
        if (session.payment_status === 'paid' && session.id) {
          const exists = await this.orderRepository.findOrderByStripeSession(
            session.id,
          );
          if (exists?.status === 'pending') {
            await this.verifySessionAndCreateOrder(session.id, exists.buyer_id);
          }
          if (
            !exists &&
            session.metadata?.buyer_id &&
            session.metadata?.items_json
          ) {
            if (session.metadata.order_id)
              throw AppError.conflict(
                'O checkout ainda não foi vinculado ao pedido.',
              );
            const buyerId = Number(session.metadata.buyer_id);
            const items = JSON.parse(session.metadata.items_json);
            const paymentIntentId =
              typeof session.payment_intent === 'string'
                ? session.payment_intent
                : session.payment_intent?.id || null;

            await this.orderRepository.createOrder(
              buyerId,
              { items },
              {
                stripeSessionId: session.id,
                stripePaymentIntentId: paymentIntentId || undefined,
                ...getPaidOrderAmounts(session),
              },
            );
          }
        }
        break;
      }

      case 'checkout.session.expired': {
        const order = await this.orderRepository.findOrderByStripeSession(
          event.data.object.id,
        );
        if (order?.status === 'pending')
          await this.orderRepository.settleReservedOrder(
            order.order_id,
            'cancelled',
          );
        break;
      }

      case 'charge.refunded': {
        const charge = event.data.object;
        if (!charge.refunded) break;
        const paymentIntentId =
          typeof charge.payment_intent === 'string'
            ? charge.payment_intent
            : charge.payment_intent?.id;
        if (paymentIntentId) {
          const order =
            await this.orderRepository.findOrderByPaymentIntent(
              paymentIntentId,
            );
          if (order && order.status !== 'refunded') {
            await this.orderRepository.refundOrder(
              order.order_id,
              order.refund_reason || 'Estorno confirmado via Stripe Webhook',
            );
          }
        }
        break;
      }
    }

    return { received: true };
  }

  /**
   * Cria uma sessão para o cadastro e a gestão de recebimento no perfil.
   */
  public async createConnectAccountSession(userId: number) {
    const { stripeSecretKey, stripePublishableKey } = envConfig;
    const mode = /^(?:sk|rk)_(test|live)_/.exec(stripeSecretKey)?.[1];
    if (
      !mode ||
      !new RegExp('^pk_' + mode + '_[A-Za-z0-9]+$').test(stripePublishableKey)
    ) {
      throw new AppError(
        'O cadastro de recebimento precisa ser configurado pela plataforma.',
        503,
      );
    }

    const seller = await prisma.user.findUnique({
      where: { user_id: userId },
      select: { email: true, role: true, stripe_account_id: true },
    });
    if (!seller) throw AppError.notFound('Vendedor não encontrado.');

    if (seller.role !== 'creator' && seller.role !== 'admin') {
      throw AppError.forbidden(
        'O cadastro de recebimento precisa de um perfil de vendedor.',
      );
    }

    const stripe = getStripe();
    let accountId = seller.stripe_account_id;
    if (!accountId) {
      const accountParams: Stripe.AccountCreateParams = {
        type: 'express',
        country: 'BR',
        email: seller.email,
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        metadata: { user_id: String(userId) },
      };
      const options = {
        idempotencyKey: `seller-connect-embedded-express-br-${userId}`,
      };
      const createAccount = async () => {
        for (const retryDelay of [0, 300, 700, 1500]) {
          if (retryDelay) await delay(retryDelay);
          try {
            return await stripe.accounts.create(accountParams, options);
          } catch (error) {
            if (
              !(error instanceof Stripe.errors.StripeError) ||
              error.code !== 'idempotency_key_in_use'
            ) {
              throw error;
            }
          }
        }
        throw AppError.conflict(
          'Seu cadastro de recebimento ainda está sendo iniciado. Aguarde alguns segundos e tente novamente.',
        );
      };
      const account = await createAccount();
      await prisma.user.updateMany({
        where: { user_id: userId, stripe_account_id: null },
        data: {
          stripe_account_id: account.id,
          stripe_account_status: 'pending',
        },
      });
      const linked = await prisma.user.findUnique({
        where: { user_id: userId },
        select: { stripe_account_id: true },
      });
      accountId = linked?.stripe_account_id ?? null;
      if (!accountId)
        throw AppError.badRequest(
          'Não foi possível vincular a conta de recebimento.',
        );
    }

    const account = await stripe.accounts.retrieve(accountId);
    const features = {
      external_account_collection: true,
      disable_stripe_user_authentication:
        account.controller?.requirement_collection === 'application',
    };
    const session = await stripe.accountSessions.create({
      account: accountId,
      components: {
        account_onboarding: { enabled: true, features },
        account_management: { enabled: true, features },
      },
    });
    return {
      clientSecret: session.client_secret,
      publishableKey: stripePublishableKey,
    };
  }

  public async createOrGetConnectAccount(
    userId: number,
  ): Promise<{ accountId: string; onboardingUrl: string }> {
    const user = (await prisma.user.findUnique({
      where: { user_id: userId },
      select: {
        user_id: true,
        username: true,
        email: true,
        stripe_account_id: true,
      },
    })) as {
      user_id: number;
      username: string;
      email: string;
      stripe_account_id?: string | null;
    } | null;

    if (!user) {
      throw AppError.notFound('Criador não encontrado.');
    }

    let accountId = user.stripe_account_id;

    if (!accountId) {
      accountId = await this.createStripeAccountInternal(user);

      await prisma.user.update({
        where: { user_id: userId },
        data: {
          stripe_account_id: accountId,
          stripe_account_status: 'pending',
        },
      });
    }

    const refreshUrl = `${envConfig.clientUrl}/admin/perfil?stripe_refresh=true`;
    const returnUrl = `${envConfig.clientUrl}/admin/perfil?stripe_success=true`;

    const onboardingUrl = await this.createAccountLinkInternal(
      accountId,
      refreshUrl,
      returnUrl,
    );

    return {
      accountId,
      onboardingUrl,
    };
  }

  /**
   * Consulta o status da conta Stripe Connect do criador
   */
  public async getConnectAccountStatus(userId: number): Promise<{
    hasAccount: boolean;
    accountId?: string | null;
    status: string;
    transfersEnabled: boolean;
    payoutsEnabled: boolean;
    chargesEnabled: boolean;
    disabledReason?: string | null;
    requirementsDetails?: string | null;
  }> {
    const user = (await prisma.user.findUnique({
      where: { user_id: userId },
      select: {
        user_id: true,
        stripe_account_id: true,
        stripe_account_status: true,
      },
    })) as {
      user_id: number;
      stripe_account_id?: string | null;
      stripe_account_status?: string | null;
    } | null;

    if (!user || !user.stripe_account_id) {
      return {
        hasAccount: false,
        status: 'unconfigured',
        transfersEnabled: false,
        payoutsEnabled: false,
        chargesEnabled: false,
      };
    }

    try {
      const account = await getStripe().accounts.retrieve(
        user.stripe_account_id,
      );
      const transfersActive = account.capabilities?.transfers === 'active';
      const isRestricted = Boolean(account.requirements?.disabled_reason);

      let status = 'pending';
      if (transfersActive) {
        status = 'active';
      } else if (isRestricted) {
        status = 'restricted';
      } else if (account.details_submitted) {
        status = 'pending_verification';
      }

      if (user.stripe_account_status !== status) {
        await prisma.user.update({
          where: { user_id: userId },
          data: { stripe_account_status: status },
        });
      }

      const pendingList = account.requirements?.pending_verification || [];
      const currentlyDue = account.requirements?.currently_due || [];
      let requirementsDetails: string | null = null;
      if (pendingList.length > 0) {
        requirementsDetails = `Pendente de validação pela Stripe: ${pendingList.join(', ')}`;
      } else if (currentlyDue.length > 0) {
        requirementsDetails = `Informações pendentes: ${currentlyDue.join(', ')}`;
      }

      return {
        hasAccount: true,
        accountId: user.stripe_account_id,
        status,
        transfersEnabled: transfersActive,
        payoutsEnabled: Boolean(account.payouts_enabled),
        chargesEnabled: Boolean(account.charges_enabled),
        disabledReason: account.requirements?.disabled_reason || null,
        requirementsDetails,
      };
    } catch {
      // Stripe indisponível: devolve o último status conhecido.
      return {
        hasAccount: true,
        accountId: user.stripe_account_id,
        status: user.stripe_account_status || 'pending',
        transfersEnabled: false,
        payoutsEnabled: false,
        chargesEnabled: false,
      };
    }
  }

  /**
   * Sincroniza e atualiza o status da conta Stripe Connect do criador
   */
  public async syncConnectAccount(userId: number) {
    return this.getConnectAccountStatus(userId);
  }

  /**
   * Desconecta ou limpa o vínculo da conta Stripe Connect do criador
   * Permite criar uma nova conta caso a anterior esteja restrita ou em erro
   */
  public async disconnectConnectAccount(
    userId: number,
  ): Promise<{ success: boolean; message: string }> {
    await prisma.user.update({
      where: { user_id: userId },
      data: {
        stripe_account_id: null,
        stripe_account_status: null,
      },
    });

    return {
      success: true,
      message:
        'Conta Stripe desconectada com sucesso. Agora você pode conectar uma nova conta.',
    };
  }

  /**
   * Cria uma conta conectada usando a nova API Accounts v2 do Stripe (com fallback para v1)
   */
  private async createStripeAccountInternal(user: {
    user_id: number;
    username: string;
    email: string;
  }): Promise<string> {
    try {
      // 1. Tenta criar usando a API Accounts v2 do Stripe (obrigatória para novas integrações Connect)
      const v2Account = await getStripe().v2.core.accounts.create({
        contact_email: user.email,
        identity: { country: 'BR' },
        dashboard: 'express',
        defaults: {
          responsibilities: {
            fees_collector: 'application',
            losses_collector: 'application',
          },
        },
        configuration: {
          merchant: {
            capabilities: {
              card_payments: { requested: true },
            },
          },
          recipient: {
            capabilities: {
              stripe_balance: {
                stripe_transfers: { requested: true },
              },
            },
          },
        },
        metadata: {
          user_id: String(user.user_id),
          username: user.username,
        },
      });

      return v2Account.id;
    } catch (v2Error) {
      // 2. Se Accounts v2 falhar, tenta v1 como fallback
      try {
        const v1Account = await getStripe().accounts.create({
          type: 'express',
          country: 'BR',
          email: user.email,
          business_type: 'individual',
          capabilities: {
            transfers: { requested: true },
            card_payments: { requested: true },
          },
          metadata: {
            user_id: String(user.user_id),
            username: user.username,
          },
        });
        return v1Account.id;
      } catch (v1Error) {
        const messageOf = (error: unknown) =>
          error instanceof Error ? error.message : '';
        const finalMsg = messageOf(v2Error) || messageOf(v1Error);
        if (finalMsg?.includes('signed up for Connect')) {
          throw AppError.badRequest(
            'O Stripe Connect ainda não está ativado na sua conta da Stripe. Acesse https://dashboard.stripe.com/test/connect e clique em "Get started with Connect" para habilitar a criação de contas de vendedores.',
          );
        }
        if (
          finalMsg?.includes('platform-profile') ||
          finalMsg?.includes('managing losses')
        ) {
          throw AppError.badRequest(
            'A Stripe exige que você revise o Perfil da Plataforma e as responsabilidades de perdas. Acesse https://dashboard.stripe.com/settings/connect/platform-profile no seu navegador, revise e salve a configuração.',
          );
        }
        throw AppError.badRequest(
          `Erro ao criar conta no Stripe Connect: ${finalMsg}`,
        );
      }
    }
  }

  /**
   * Gera o link de onboarding do Stripe (v2 com fallback para v1)
   */
  private async createAccountLinkInternal(
    accountId: string,
    refreshUrl: string,
    returnUrl: string,
  ): Promise<string> {
    try {
      const v2Link = await getStripe().v2.core.accountLinks.create({
        account: accountId,
        use_case: {
          type: 'account_onboarding',
          account_onboarding: {
            refresh_url: refreshUrl,
            return_url: returnUrl,
          },
        },
      });
      return v2Link.url;
    } catch {
      // Accounts v2 indisponível: usa a API v1.
      const v1Link = await getStripe().accountLinks.create({
        account: accountId,
        refresh_url: refreshUrl,
        return_url: returnUrl,
        type: 'account_onboarding',
      });
      return v1Link.url;
    }
  }
}
