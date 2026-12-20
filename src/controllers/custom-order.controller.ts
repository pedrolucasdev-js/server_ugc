import { FastifyReply, FastifyRequest } from 'fastify';
import { CustomOrderService } from '../services/custom-order.service.js';
import {
  ICreateCustomOrderDTO,
  ICustomOrder,
  IUpdateCustomOrderStatusDTO,
} from '../interfaces/custom-order.interface.js';
import { IApiResponse } from '../interfaces/http.interface.js';
import { AppError } from '../errors/app-error.js';

export class CustomOrderController {
  constructor(private readonly customOrderService: CustomOrderService) {}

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

  public create = async (
    request: FastifyRequest<{ Body: ICreateCustomOrderDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = await this.getAuthUserId(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar autenticado para criar um pedido personalizado.',
      );
    }

    const order = await this.customOrderService.create(userId, request.body);
    const response: IApiResponse<ICustomOrder> = {
      success: true,
      message: 'Pedido personalizado solicitado com sucesso!',
      data: order,
      timestamp: new Date().toISOString(),
    };
    reply.status(201).send(response);
  };

  public myOrders = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = await this.getAuthUserId(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar autenticado para ver seus pedidos.',
      );
    }

    const orders = await this.customOrderService.listByBuyer(userId);
    const response: IApiResponse<ICustomOrder[]> = {
      success: true,
      data: orders,
      timestamp: new Date().toISOString(),
    };
    reply.status(200).send(response);
  };

  public sellerOrders = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = await this.getAuthUserId(request);
    if (!userId) {
      throw AppError.unauthorized(
        'Você precisa estar autenticado como vendedor.',
      );
    }

    const orders = await this.customOrderService.listBySeller(userId);
    const response: IApiResponse<ICustomOrder[]> = {
      success: true,
      data: orders,
      timestamp: new Date().toISOString(),
    };
    reply.status(200).send(response);
  };

  public getById = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const id = Number(request.params.id);
    const userId = await this.getAuthUserId(request);
    const order = await this.customOrderService.getById(id);
    if (order.buyer_id !== userId && order.seller_id !== userId)
      throw AppError.notFound();
    const response: IApiResponse<ICustomOrder> = {
      success: true,
      data: order,
      timestamp: new Date().toISOString(),
    };
    reply.status(200).send(response);
  };

  public updateStatus = async (
    request: FastifyRequest<{
      Params: { id: string };
      Body: IUpdateCustomOrderStatusDTO;
    }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = await this.getAuthUserId(request);
    if (!userId) {
      throw AppError.unauthorized('Você precisa estar autenticado.');
    }

    const id = Number(request.params.id);
    const updated = await this.customOrderService.updateStatus(
      id,
      userId,
      request.body,
    );
    const response: IApiResponse<ICustomOrder> = {
      success: true,
      message: 'Status do pedido atualizado!',
      data: updated,
      timestamp: new Date().toISOString(),
    };
    reply.status(200).send(response);
  };
}
