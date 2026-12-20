import { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../lib/prisma.js';
import {
  IAuthResponseDTO,
  IAuthService,
  ILoginRequestDTO,
  IRegisterRequestDTO,
} from '../interfaces/auth.interface.js';
import { IApiResponse } from '../interfaces/http.interface.js';
import {
  IUpdateUserProfileDTO,
  IUserWithoutPassword,
} from '../interfaces/user.interface.js';
import { AppError } from '../errors/app-error.js';

export class AuthController {
  constructor(private readonly authService: IAuthService) {}

  public register = async (
    request: FastifyRequest<{ Body: IRegisterRequestDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const result = await this.authService.register(request.body);
    const response: IApiResponse<IAuthResponseDTO> = {
      success: true,
      message: 'Usuário registrado com sucesso',
      data: result,
      timestamp: new Date().toISOString(),
    };

    reply.header('Cache-Control', 'no-store').status(201).send(response);
  };

  public login = async (
    request: FastifyRequest<{ Body: ILoginRequestDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const result = await this.authService.login(request.body);

    const response: IApiResponse<IAuthResponseDTO> = {
      success: true,
      message: 'Login realizado com sucesso',
      data: result,
      timestamp: new Date().toISOString(),
    };

    reply.header('Cache-Control', 'no-store').status(200).send(response);
  };

  private async getAuthUserId(request: FastifyRequest): Promise<number> {
    const claims = await request.jwtVerify<{
      user_id?: number;
      sub?: string;
    }>();
    const userId = Number(claims.user_id ?? claims.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0)
      throw AppError.unauthorized();
    return userId;
  }

  public getProfile = async (
    request: FastifyRequest<{ Params: { id?: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = await this.getAuthUserId(request);
    if (request.params?.id && Number(request.params.id) !== userId)
      throw AppError.forbidden();

    const user = await this.authService.getProfile(userId);
    if (user.status !== 'active') throw AppError.forbidden();
    reply.header('Cache-Control', 'no-store');

    const response: IApiResponse<IUserWithoutPassword> = {
      success: true,
      data: user,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public updateProfile = async (
    request: FastifyRequest<{ Body: IUpdateUserProfileDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = await this.getAuthUserId(request);
    const user = await this.authService.updateProfile(userId, request.body);

    const response: IApiResponse<IUserWithoutPassword> = {
      success: true,
      message: 'Perfil atualizado com sucesso!',
      data: user,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public getSellerProfile = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const rawId = request.params.id;
    const sellerId = Number(rawId);

    let user = null;
    if (!isNaN(sellerId) && sellerId > 0) {
      user = await prisma.user.findUnique({
        where: { user_id: sellerId },
        select: {
          user_id: true,
          username: true,
          avatar_url: true,
          banner_url: true,
          bio: true,
          role: true,
          status: true,
          roblox_user_id: true,
          roblox_profile_url: true,
          created_at: true,
        },
      });
    } else if (rawId) {
      user = await prisma.user.findUnique({
        where: { username: rawId },
        select: {
          user_id: true,
          username: true,
          avatar_url: true,
          banner_url: true,
          bio: true,
          role: true,
          status: true,
          roblox_user_id: true,
          roblox_profile_url: true,
          created_at: true,
        },
      });
    }

    if (!user) {
      reply.status(404).send({
        success: false,
        message: 'Vendedor não encontrado.',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const products = await prisma.product.findMany({
      where: {
        creator_id: user.user_id,
        status: 'published',
      },
      orderBy: { created_at: 'desc' },
      include: {
        category: true,
      },
    });

    const salesCount = await prisma.orderItem.count({
      where: {
        seller_id: user.user_id,
        order: { status: 'completed' },
      },
    });

    const reviews = await prisma.review.findMany({
      where: { seller_id: user.user_id },
      orderBy: { created_at: 'desc' },
      include: {
        buyer: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
          },
        },
        product: {
          select: {
            item_id: true,
            title: true,
            thumbnail_url: true,
          },
        },
      },
    });

    const totalReviews = reviews.length;
    const avgRating =
      totalReviews > 0
        ? Math.round(
            (reviews.reduce((acc, r) => acc + r.rating, 0) / totalReviews) * 10,
          ) / 10
        : 5.0;

    const data = {
      seller: user,
      products,
      stats: {
        total_products: products.length,
        total_sales: salesCount,
        average_rating: avgRating,
        total_reviews: totalReviews,
      },
      reviews,
    };

    reply.status(200).send({
      success: true,
      data,
      timestamp: new Date().toISOString(),
    });
  };

  public createReview = async (
    request: FastifyRequest<{
      Params: { id: string };
      Body: { rating: number; comment?: string; product_id?: number };
    }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const authUserId = await this.getAuthUserId(request);
    const sellerId = Number(request.params.id);
    if (!sellerId || isNaN(sellerId)) {
      reply.status(400).send({
        success: false,
        message: 'ID do vendedor inválido.',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (sellerId === authUserId) {
      reply.status(400).send({
        success: false,
        message: 'Você não pode avaliar seu próprio perfil.',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const rating = Math.min(
      5,
      Math.max(1, Math.round(Number(request.body.rating || 5)) || 5),
    );
    const rawComment =
      typeof request.body.comment === 'string'
        ? request.body.comment.trim()
        : '';
    if (rawComment.length > 2000)
      throw AppError.badRequest(
        'O comentário pode ter no máximo 2.000 caracteres.',
      );
    const comment = rawComment || null;
    const productId = request.body.product_id
      ? Number(request.body.product_id)
      : null;
    if (
      productId !== null &&
      (!Number.isSafeInteger(productId) || productId <= 0)
    ) {
      throw AppError.badRequest('Produto inválido.');
    }

    // Só avalia quem comprou do vendedor (pedido concluído ou encomenda finalizada).
    const purchase = await prisma.orderItem.findFirst({
      where: {
        seller_id: sellerId,
        ...(productId ? { product_id: productId } : {}),
        order: { buyer_id: authUserId, status: 'completed' },
      },
      select: { order_item_id: true },
    });
    const customOrder =
      purchase || productId
        ? null
        : await prisma.customOrder.findFirst({
            where: {
              buyer_id: authUserId,
              seller_id: sellerId,
              status: 'completed',
            },
            select: { custom_order_id: true },
          });
    if (!purchase && !customOrder) {
      throw AppError.forbidden(
        'Você só pode avaliar vendedores de quem comprou.',
      );
    }

    const alreadyReviewed = await prisma.review.findFirst({
      where: {
        buyer_id: authUserId,
        seller_id: sellerId,
        product_id: productId,
      },
      select: { review_id: true },
    });
    if (alreadyReviewed)
      throw AppError.conflict('Você já avaliou esta compra.');

    const newReview = await prisma.review.create({
      data: {
        seller_id: sellerId,
        buyer_id: authUserId,
        product_id: productId,
        rating,
        comment,
      },
      include: {
        buyer: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
          },
        },
        product: {
          select: {
            item_id: true,
            title: true,
            thumbnail_url: true,
          },
        },
      },
    });

    reply.status(201).send({
      success: true,
      message: 'Avaliação enviada com sucesso!',
      data: newReview,
      timestamp: new Date().toISOString(),
    });
  };
}

export class FindUserController {
  constructor(private readonly authService: IAuthService) {}

  public findAll = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const result = await this.authService.findAll();

    const response: IApiResponse<IUserWithoutPassword[]> = {
      success: true,
      message: 'Usuários listados com sucesso',
      data: result,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };
}
