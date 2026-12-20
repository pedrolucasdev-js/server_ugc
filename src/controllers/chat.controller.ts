import { AppError } from '../errors/app-error.js';
import { FastifyReply, FastifyRequest } from 'fastify';
import { ChatService } from '../services/chat.service.js';
import { notifyChatChange } from '../services/chat-events.js';
import {
  IChatMessage,
  IChatConversationSummary,
  ISendMessageDTO,
  IChatCustomOrderProposal,
  ChatProposalDetails,
} from '../interfaces/chat.interface.js';
import { IApiResponse } from '../interfaces/http.interface.js';
import { prisma } from '../lib/prisma.js';

export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  public async requireUserId(request: FastifyRequest): Promise<number> {
    const claims = await request.jwtVerify<{
      user_id?: number;
      sub?: string;
    }>();
    const userId = Number(claims.user_id ?? claims.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0)
      throw AppError.unauthorized();
    return userId;
  }

  public getMessages = async (
    request: FastifyRequest<{ Params: { conversationId: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const { conversationId } = request.params;
    const authUserId = await this.requireUserId(request);
    const messages = await this.chatService.getMessages(
      conversationId,
      authUserId,
    );

    const response: IApiResponse<IChatMessage[]> = {
      success: true,
      data: messages,
      timestamp: new Date().toISOString(),
    };
    reply
      .header('Cache-Control', 'private, no-store')
      .status(200)
      .send(response);
  };

  public sendMessage = async (
    request: FastifyRequest<{ Body: ISendMessageDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const authUserId = await this.requireUserId(request);
    const payload = { ...request.body };

    // Se o usuário estiver autenticado por JWT, garante que ele não falsifique sender_id
    payload.sender_id = authUserId;

    const message = await this.chatService.sendMessage(payload);
    notifyChatChange(message.conversationId);

    const response: IApiResponse<IChatMessage> = {
      success: true,
      data: message,
      message: 'Mensagem enviada com sucesso.',
      timestamp: new Date().toISOString(),
    };
    reply.status(201).send(response);
  };

  public listConversations = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const userId = await this.requireUserId(request);
    const conversations = await this.chatService.listConversations(userId);

    const response: IApiResponse<IChatConversationSummary[]> = {
      success: true,
      data: conversations,
      timestamp: new Date().toISOString(),
    };
    reply
      .header('Cache-Control', 'private, no-store')
      .status(200)
      .send(response);
  };

  public updateProposalStatus = async (
    request: FastifyRequest<{
      Params: { conversationId: string; proposalId: string };
      Body: { status: IChatCustomOrderProposal['status'] | 'approved' };
    }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const { conversationId, proposalId } = request.params;
    const { status } = request.body;
    const authUserId = await this.requireUserId(request);
    const result = await this.chatService.updateProposalStatus(
      conversationId,
      proposalId,
      status,
      authUserId,
    );
    if (result.updated) notifyChatChange(conversationId);

    const response: IApiResponse<typeof result> = {
      success: result.updated,
      data: result,
      message: 'Status da proposta atualizado.',
      timestamp: new Date().toISOString(),
    };
    reply.status(200).send(response);
  };

  public changeProposal = async (
    request: FastifyRequest<{
      Params: { conversationId: string; proposalId: string };
      Body: ChatProposalDetails;
    }>,
  ) => {
    const sellerId = await this.requireUserId(request);
    const { conversationId, proposalId } = request.params;
    if (request.method === 'PATCH' && !request.body)
      throw AppError.badRequest('Informe os dados da proposta.');
    if (request.method === 'DELETE')
      await this.chatService.deleteProposal(
        conversationId,
        proposalId,
        sellerId,
      );
    else
      await this.chatService.changeProposal(
        conversationId,
        proposalId,
        sellerId,
        request.body,
      );
    notifyChatChange(conversationId);
    return { success: true };
  };

  public deleteConversation = async (
    request: FastifyRequest<{ Params: { conversationId: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const { conversationId } = request.params;
    const authUserId = await this.requireUserId(request);
    const success = await this.chatService.deleteConversation(
      conversationId,
      authUserId,
    );
    if (success) notifyChatChange(conversationId);

    const response: IApiResponse<{ deleted: boolean }> = {
      success,
      data: { deleted: success },
      message: 'Conversa removida.',
      timestamp: new Date().toISOString(),
    };
    reply.status(200).send(response);
  };

  public getClientInfo = async (
    request: FastifyRequest<{ Params: { clientId: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const requesterId = await this.requireUserId(request);
    const rawId = request.params.clientId;
    const clientId = Number(rawId);

    if (!Number.isSafeInteger(clientId) || clientId <= 0) {
      reply.status(400).send({
        success: false,
        message: 'ID de cliente inválido.',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    // Só o master ou um vendedor que tem vínculo com este cliente (pedido para seguir,
    // seguidor ou conversa) pode ver o resumo. O e-mail fica visível só para o master.
    const requester = await prisma.user.findUnique({
      where: { user_id: requesterId },
      select: { role: true, masterrole: true, status: true },
    });
    const isMaster =
      requester?.status === 'active' &&
      (requester.role === 'admin' || requester.masterrole);
    if (!isMaster) {
      const related =
        requester?.status === 'active' &&
        (await prisma.sellerFollow.count({
          where: { seller_id: requesterId, follower_id: clientId },
        })) +
          (await prisma.chatMessage.count({
            where: {
              OR: [
                { sender_id: requesterId, receiver_id: clientId },
                { sender_id: clientId, receiver_id: requesterId },
              ],
            },
          })) >
          0;
      if (!related) {
        reply.status(404).send({
          success: false,
          message: 'Cliente não encontrado.',
          timestamp: new Date().toISOString(),
        });
        return;
      }
    }

    try {
      const found = await this.chatService.getClientInfo(clientId);
      const user = found && !isMaster ? { ...found, email: undefined } : found;
      if (!user) {
        reply.status(404).send({
          success: false,
          message: 'Cliente não encontrado.',
          timestamp: new Date().toISOString(),
        });
        return;
      }

      reply.status(200).send({
        success: true,
        data: user,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      // Não repassa a mensagem interna (pode conter detalhes do banco) ao cliente.
      request.log.error({ err }, 'Falha ao buscar informações do cliente');
      reply.status(500).send({
        success: false,
        message: 'Erro ao buscar informações do cliente.',
        timestamp: new Date().toISOString(),
      });
    }
  };
}
