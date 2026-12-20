import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { ChatController } from '../controllers/chat.controller.js';
import { ChatRepository } from '../repositories/chat.repository.js';
import { ChatService } from '../services/chat.service.js';
import {
  ISendMessageDTO,
  IChatCustomOrderProposal,
  ChatProposalDetails,
} from '../interfaces/chat.interface.js';

import { verifyProposalCheckout } from '../services/proposal-payment.service.js';
import {
  createAsaasProposalCheckout,
  verifyAsaasProposalPayment,
} from '../services/asaas-proposal-payment.service.js';
import { AppError } from '../errors/app-error.js';
import { openChatEvents } from '../services/chat-events.js';

const chatRepository = new ChatRepository();
const chatService = new ChatService(chatRepository);
const chatController = new ChatController(chatService);

export const chatRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  fastify.get('/events', async (request, reply) => {
    const userId = await chatController.requireUserId(request);
    const { exp } = request.user as { exp?: number };
    const stream = openChatEvents(userId, exp);
    return reply
      .type('text/event-stream; charset=utf-8')
      .header('Cache-Control', 'no-store, no-transform')
      .header('X-Accel-Buffering', 'no')
      .send(stream);
  });

  // Listar conversas do usuário ou vendedor
  fastify.get('/conversations', chatController.listConversations);

  // Buscar mensagens de uma conversa
  fastify.get<{ Params: { conversationId: string } }>(
    '/messages/:conversationId',
    chatController.getMessages,
  );

  // Enviar nova mensagem (texto, arquivos, proposta)
  fastify.post<{ Body: ISendMessageDTO }>(
    '/messages',
    chatController.sendMessage,
  );

  // Atualizar status de uma proposta de pedido personalizado no chat
  fastify.patch<{
    Params: { conversationId: string; proposalId: string };
    Body: { status: IChatCustomOrderProposal['status'] | 'approved' };
  }>(
    '/proposals/:conversationId/:proposalId',
    chatController.updateProposalStatus,
  );

  fastify.route<{
    Params: { conversationId: string; proposalId: string };
    Body: ChatProposalDetails;
  }>({
    method: ['PATCH', 'DELETE'],
    url: '/proposals/:conversationId/:proposalId/details',
    bodyLimit: 65536,
    handler: chatController.changeProposal,
  });

  fastify.post<{ Params: { proposalId: string; stage: string } }>(
    '/proposals/:proposalId/checkout/:stage',
    async (request) => {
      const userId = await chatController.requireUserId(request);
      const id = Number(request.params.proposalId);
      const { stage } = request.params;
      if (
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        (stage !== 'deposit' && stage !== 'balance')
      ) {
        throw AppError.badRequest('Etapa de pagamento inválida.');
      }
      return {
        success: true,
        data: await createAsaasProposalCheckout(id, userId, stage),
      };
    },
  );

  fastify.post<{ Body: { sessionId?: string } }>(
    '/proposals/verify-payment',
    async (request) => {
      const buyerId = await chatController.requireUserId(request);
      const sessionId = request.body?.sessionId;
      if (
        typeof sessionId !== 'string' ||
        !/^cs_(test|live)_[A-Za-z0-9]{1,220}$/.test(sessionId)
      ) {
        throw AppError.badRequest('Sessão de pagamento inválida.');
      }
      await verifyProposalCheckout(sessionId, buyerId);
      return { success: true };
    },
  );

  fastify.post<{ Params: { proposalId: string; stage: string } }>(
    '/proposals/:proposalId/verify-asaas/:stage',
    async (request) => {
      const buyerId = await chatController.requireUserId(request);
      const id = Number(request.params.proposalId);
      const { stage } = request.params;
      if (
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        (stage !== 'deposit' && stage !== 'balance')
      ) {
        throw AppError.badRequest('Etapa de pagamento inválida.');
      }
      await verifyAsaasProposalPayment(id, buyerId, stage);
      return { success: true };
    },
  );

  // Excluir conversa
  fastify.delete<{ Params: { conversationId: string } }>(
    '/conversations/:conversationId',
    chatController.deleteConversation,
  );

  // Informações detalhadas do cliente no chat (compras, perfil, avatar)
  fastify.get<{ Params: { clientId: string } }>(
    '/client-info/:clientId',
    chatController.getClientInfo,
  );
};
