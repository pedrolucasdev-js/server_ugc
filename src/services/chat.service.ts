import { ChatRepository } from '../repositories/chat.repository.js';
import {
  IChatMessage,
  IChatConversationSummary,
  ISendMessageDTO,
  IChatCustomOrderProposal,
  ChatProposalDetails,
} from '../interfaces/chat.interface.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import {
  approveChatProposal,
  DEPOSIT_PAID_STATUSES,
  syncAsaasDepositPayment,
} from './asaas-proposal-payment.service.js';
import { requireCanMessage } from './follow.service.js';
import { createRateLimiter } from '../utils/rate-limit.js';
import type { IChatAttachment } from '../interfaces/chat.interface.js';

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_ATTACHMENTS = 10;
// Anexos só podem apontar para arquivos enviados à própria plataforma.
const UPLOADED_FILE_URL = /^\/uploads\/(images|models)\/[A-Za-z0-9_.-]{1,200}$/;

const messageLimit = createRateLimiter(
  30,
  60 * 1000,
  'Você está enviando mensagens rápido demais. Aguarde alguns segundos.',
);

/** Confere e limpa os anexos: só arquivos enviados à plataforma, com nome e tipo válidos. */
export function sanitizeAttachments(
  value: unknown,
): IChatAttachment[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > MAX_ATTACHMENTS) {
    throw AppError.badRequest(
      `Envie no máximo ${MAX_ATTACHMENTS} anexos por mensagem.`,
    );
  }
  return value.map((raw, index) => {
    const item = raw as Partial<IChatAttachment> | null;
    if (
      !item ||
      typeof item.url !== 'string' ||
      !UPLOADED_FILE_URL.test(item.url) ||
      (item.type !== 'image' && item.type !== 'file') ||
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      item.name.length > 255
    ) {
      throw AppError.badRequest(
        'Anexo inválido. Envie o arquivo pela própria conversa.',
      );
    }
    return {
      id:
        typeof item.id === 'string' && /^[\w-]{1,64}$/.test(item.id)
          ? item.id
          : `att_${index}`,
      type: item.type,
      url: item.url,
      name: item.name.replace(/[<>]/g, '').trim(),
      format:
        typeof item.format === 'string' ? item.format.slice(0, 20) : undefined,
      size:
        typeof item.size === 'number' &&
        Number.isFinite(item.size) &&
        item.size >= 0
          ? item.size
          : undefined,
    };
  });
}

export class ChatService {
  constructor(private readonly chatRepository: ChatRepository) {}

  public async getMessages(
    conversationId: string,
    currentUserId?: number,
  ): Promise<IChatMessage[]> {
    if (!conversationId) {
      throw AppError.badRequest('O ID da conversa é obrigatório.');
    }
    return this.chatRepository.getMessages(conversationId, currentUserId);
  }

  public async sendMessage(dto: ISendMessageDTO): Promise<IChatMessage> {
    if (!dto.conversation_id) {
      throw AppError.badRequest('conversation_id é obrigatório.');
    }
    dto.attachments = sanitizeAttachments(dto.attachments);
    if (
      !dto.text &&
      (!dto.attachments || dto.attachments.length === 0) &&
      !dto.proposal
    ) {
      throw AppError.badRequest(
        'A mensagem deve conter texto, anexo ou proposta.',
      );
    }

    if (dto.sender_role !== 'buyer' && dto.sender_role !== 'seller') {
      throw AppError.badRequest('Tipo de remetente inválido.');
    }
    const parts = dto.conversation_id.split('_');
    const participants = parts.map(Number);
    if (
      participants.length !== 2 ||
      participants.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
      !(Number(participants[0]) < Number(participants[1])) ||
      parts.join('_') !== participants.join('_') ||
      !participants.includes(dto.sender_id)
    ) {
      throw AppError.forbidden('Conversa inválida para este usuário.');
    }
    dto.receiver_id = participants.find((id) => id !== dto.sender_id);

    const sender = await prisma.user.findUnique({
      where: { user_id: dto.sender_id },
      select: { username: true, role: true, status: true },
    });
    if (
      sender?.status !== 'active' ||
      (dto.sender_role === 'seller' &&
        sender.role !== 'creator' &&
        sender.role !== 'admin')
    ) {
      throw AppError.forbidden('Remetente sem acesso a esta conversa.');
    }
    dto.sender_name = sender.username;

    // Só conversa quem tem vínculo aprovado (cliente seguiu e o vendedor aceitou).
    await requireCanMessage(dto.sender_id, dto.receiver_id!);
    messageLimit(dto.sender_id);

    if (dto.proposal) {
      if (dto.sender_role !== 'seller')
        throw AppError.forbidden('Somente o vendedor pode criar propostas.');
      if (
        typeof dto.proposal.id !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(dto.proposal.id)
      ) {
        throw AppError.badRequest('Identificador da proposta inválido.');
      }
      this.validateProposalDetails(dto.proposal);
    }

    // Sanitiza texto contra XSS em mensagens
    if (dto.text && typeof dto.text !== 'string')
      throw AppError.badRequest('Texto inválido.');
    if (dto.text && dto.text.length > MAX_MESSAGE_LENGTH) {
      throw AppError.badRequest(
        `A mensagem deve ter no máximo ${MAX_MESSAGE_LENGTH} caracteres.`,
      );
    }
    if (dto.text) {
      dto.text = dto.text.replace(/</g, '&lt;').replace(/>/g, '&gt;').trim();
    }

    return this.chatRepository.saveMessage(dto);
  }

  private validateProposalDetails(proposal: ChatProposalDetails) {
    if (
      !proposal ||
      typeof proposal.title !== 'string' ||
      !proposal.title.trim() ||
      proposal.title.length > 150 ||
      typeof proposal.description !== 'string' ||
      !proposal.description.trim() ||
      proposal.description.length > 10000 ||
      typeof proposal.category !== 'string' ||
      !proposal.category.trim() ||
      proposal.category.length > 50
    ) {
      throw AppError.badRequest(
        'Confira o título, a descrição e a categoria da proposta.',
      );
    }
    const budget = Number(proposal.budget);
    if (
      !Number.isFinite(budget) ||
      budget < 1 ||
      budget > 999999.99 ||
      proposal.currency !== 'BRL'
    ) {
      throw AppError.badRequest('Informe um orçamento válido em reais.');
    }
    const days = Number(proposal.deadlineDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      throw AppError.badRequest('Prazo da proposta inválido.');
    }
    proposal.referenceImages ??= [];
    if (
      !Array.isArray(proposal.referenceImages) ||
      proposal.referenceImages.length > 5 ||
      proposal.referenceImages.some(
        (url) => typeof url !== 'string' || !UPLOADED_FILE_URL.test(url),
      )
    ) {
      throw AppError.badRequest(
        'Confira as imagens de referência da proposta.',
      );
    }
    proposal.budget = Math.round(budget * 100) / 100;
    proposal.deadlineDays = days;
  }

  public async changeProposal(
    conversationId: string,
    proposalId: string,
    sellerId: number,
    details: ChatProposalDetails | null,
  ) {
    const id = Number(proposalId);
    if (
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      id > 2147483647 ||
      String(id) !== proposalId
    ) {
      throw AppError.badRequest('Proposta inválida.');
    }
    if (details !== null) this.validateProposalDetails(details);
    const changed = await this.chatRepository.changeProposal(
      conversationId,
      id,
      sellerId,
      details,
    );
    if (!changed)
      throw AppError.conflict(
        'A proposta só pode ser alterada pelo vendedor enquanto estiver pendente e sem cobrança aberta.',
      );
  }

  /**
   * Exclui uma proposta enviada pelo vendedor. Propostas com sinal pago não podem ser excluídas.
   * Se o sinal tiver cobrança aberta no Asaas, ela é consultada antes para não apagar um pagamento já feito.
   */
  public async deleteProposal(
    conversationId: string,
    proposalId: string,
    sellerId: number,
  ) {
    const id = Number(proposalId);
    if (
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      id > 2147483647 ||
      String(id) !== proposalId
    ) {
      throw AppError.badRequest('Proposta inválida.');
    }
    const proposal = await this.chatRepository.findSellerProposal(
      conversationId,
      id,
      sellerId,
    );
    if (!proposal || proposal.status === 'cancelled')
      throw AppError.notFound('Proposta não encontrada.');

    const depositPaidMessage =
      'Esta proposta já tem o sinal pago e não pode ser excluída.';
    if (
      proposal.payment_enabled &&
      DEPOSIT_PAID_STATUSES.includes(proposal.status)
    ) {
      throw AppError.conflict(depositPaidMessage);
    }
    if (
      proposal.payment_enabled &&
      proposal.status === 'pending' &&
      proposal.deposit_session_id
    ) {
      // Cobranças antigas (Stripe) não têm consulta aqui: mantém o bloqueio por segurança.
      if (!proposal.deposit_session_id.startsWith('asaas:')) {
        throw AppError.conflict(
          'O pagamento do sinal desta proposta ainda está aberto. Tente novamente mais tarde.',
        );
      }
      if (await syncAsaasDepositPayment(id))
        throw AppError.conflict(depositPaidMessage);
    }

    const cancelled = await this.chatRepository.cancelProposal(id, {
      status: proposal.status,
      deposit_session_id: proposal.deposit_session_id,
      balance_session_id: proposal.balance_session_id,
    });
    if (!cancelled)
      throw AppError.conflict(
        'A proposta mudou enquanto era excluída. Atualize a conversa e tente novamente.',
      );
  }

  public async getClientInfo(clientId: number) {
    return this.chatRepository.getUserClientInfo(clientId);
  }

  public async listConversations(
    userId?: number,
  ): Promise<IChatConversationSummary[]> {
    return this.chatRepository.listConversations(userId);
  }

  public async updateProposalStatus(
    conversationId: string,
    proposalId: string,
    status: IChatCustomOrderProposal['status'] | 'approved',
    currentUserId: number,
  ): Promise<{
    updated: boolean;
    status?: IChatCustomOrderProposal['status'];
  }> {
    if (!conversationId || !proposalId) {
      throw AppError.badRequest(
        'conversationId e proposalId são obrigatórios.',
      );
    }
    if (status === 'approved') {
      const id = Number(proposalId);
      if (!Number.isSafeInteger(id) || id <= 0)
        throw AppError.badRequest('Proposta inválida.');
      return {
        updated: true,
        status: await approveChatProposal(id, conversationId, currentUserId),
      };
    }
    const updated = await this.chatRepository.updateProposalStatus(
      conversationId,
      proposalId,
      status,
      currentUserId,
    );
    return { updated, status: updated ? status : undefined };
  }

  public async deleteConversation(
    conversationId: string,
    currentUserId: number,
  ): Promise<boolean> {
    if (!conversationId) {
      throw AppError.badRequest('conversationId é obrigatório.');
    }
    const deleted = await this.chatRepository.deleteConversation(
      conversationId,
      currentUserId,
    );
    if (!deleted)
      throw AppError.conflict(
        'A conversa não pode ser excluída. O histórico de propostas com pagamento é preservado.',
      );
    return deleted;
  }
}
