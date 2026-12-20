import { FastifyReply, FastifyRequest } from 'fastify';
import { StripeService } from '../services/stripe.service.js';
import {
  ICreateStripeCheckoutDTO,
  IRefundOrderDTO,
  IOrder,
} from '../interfaces/order.interface.js';
import { IApiResponse } from '../interfaces/http.interface.js';
import { AppError } from '../errors/app-error.js';
import { envConfig } from '../config/env.config.js';
import { prisma } from '../lib/prisma.js';

export class StripeController {
  constructor(private readonly stripeService: StripeService) {}

  private async getAuthUser(
    request: FastifyRequest,
  ): Promise<{ userId: number; role: string }> {
    const claims = await request.jwtVerify<{
      user_id?: number;
      sub?: string;
    }>();
    const userId = Number(claims.user_id ?? claims.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0)
      throw AppError.unauthorized();
    const user = await prisma.user.findUnique({
      where: { user_id: userId },
      select: { role: true, status: true },
    });
    if (user?.status !== 'active') throw AppError.forbidden();
    return { userId, role: user.role };
  }

  public getConfig = async (
    _request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const response: IApiResponse<{ publishableKey: string }> = {
      success: true,
      data: {
        publishableKey: /^pk_(test|live)_[A-Za-z0-9]+$/.test(
          envConfig.stripePublishableKey,
        )
          ? envConfig.stripePublishableKey
          : '',
      },
      timestamp: new Date().toISOString(),
    };
    reply.status(200).send(response);
  };

  public createCheckoutSession = async (
    request: FastifyRequest<{ Body: ICreateStripeCheckoutDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const { userId } = await this.getAuthUser(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar logado para iniciar o pagamento.',
      );
    }

    const session = await this.stripeService.createCheckoutSession(
      userId,
      request.body,
    );
    const response: IApiResponse<{ url: string | null; sessionId: string }> = {
      success: true,
      message: 'Sessão de pagamento Stripe criada com sucesso!',
      data: session,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public verifySession = async (
    request: FastifyRequest<{ Body: { session_id: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const { userId } = await this.getAuthUser(request);
    const { session_id } = request.body || {};
    if (!session_id) {
      throw AppError.badRequest('O session_id da Stripe é obrigatório.');
    }

    const order = await this.stripeService.verifySessionAndCreateOrder(
      session_id,
      userId,
    );

    const response: IApiResponse<IOrder> = {
      success: true,
      message: 'Pagamento confirmado e pedido gerado com sucesso!',
      data: order,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public refund = async (
    request: FastifyRequest<{ Body: IRefundOrderDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const { userId, role } = await this.getAuthUser(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar logado para solicitar reembolso.',
      );
    }

    const order = await this.stripeService.refundOrder(
      userId,
      role,
      request.body,
    );
    const response: IApiResponse<IOrder> = {
      success: true,
      message:
        order.status === 'refunded'
          ? 'Reembolso confirmado pelo Stripe.'
          : 'Reembolso em processamento.',
      data: order,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public webhook = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const sig = request.headers['stripe-signature'] as string | undefined;
    const result = await this.stripeService.handleWebhook(request.body, sig);
    reply.status(200).send(result);
  };

  public createConnectAccountSession = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const { userId } = await this.getAuthUser(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar logado como criador para conectar sua conta Stripe.',
      );
    }

    const session =
      await this.stripeService.createConnectAccountSession(userId);
    const response: IApiResponse<typeof session> = {
      success: true,
      data: session,
      timestamp: new Date().toISOString(),
    };

    reply.header('Cache-Control', 'no-store').status(200).send(response);
  };

  public createConnectAccount = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const { userId } = await this.getAuthUser(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar logado como criador para conectar sua conta Stripe.',
      );
    }

    const result = await this.stripeService.createOrGetConnectAccount(userId);

    const response: IApiResponse<{ accountId: string; onboardingUrl: string }> =
      {
        success: true,
        message: 'Link de integração Stripe Connect gerado com sucesso!',
        data: result,
        timestamp: new Date().toISOString(),
      };

    reply.status(200).send(response);
  };

  public getConnectAccountStatus = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const { userId } = await this.getAuthUser(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar logado para consultar o status da conta Stripe.',
      );
    }

    const status = await this.stripeService.getConnectAccountStatus(userId);

    const response: IApiResponse<typeof status> = {
      success: true,
      data: status,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public syncConnectAccount = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const { userId } = await this.getAuthUser(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar logado para sincronizar sua conta Stripe.',
      );
    }

    const status = await this.stripeService.syncConnectAccount(userId);

    const response: IApiResponse<typeof status> = {
      success: true,
      message: 'Status da conta Stripe Connect atualizado com sucesso!',
      data: status,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public disconnectConnectAccount = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const { userId } = await this.getAuthUser(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar logado para desconectar sua conta Stripe.',
      );
    }

    const result = await this.stripeService.disconnectConnectAccount(userId);

    const response: IApiResponse<typeof result> = {
      success: true,
      message: result.message,
      data: result,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };
}
