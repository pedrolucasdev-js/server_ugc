import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import {
  IChatMessage,
  IChatConversationSummary,
  ISendMessageDTO,
  IChatCustomOrderProposal,
  IChatAttachment,
  ChatProposalDetails,
  ChatSenderRole,
} from '../interfaces/chat.interface.js';

/** Linha retornada pelas consultas SQL do chat (colunas de chat_messages + joins). */
interface ChatRow {
  message_id: number;
  conversation_id: string;
  sender_id: number;
  receiver_id: number;
  sender_role: ChatSenderRole;
  text: string | null;
  attachments_json: string | null;
  proposal_id: number | null;
  is_read?: boolean;
  created_at: Date | string | null;
  sender_name?: string | null;
  receiver_name?: string | null;
  other_user_id: number;
  other_username?: string | null;
  other_avatar?: string | null;
  other_role?: string | null;
  last_incoming_message_id?: number | null;
  custom_order_id?: number | null;
  proposal_title?: string | null;
  proposal_category?: string | null;
  proposal_description?: string | null;
  proposal_budget?: number | string | null;
  proposal_currency?: string | null;
  proposal_deadline_days?: number | null;
  proposal_reference_images?: string | string[] | null;
  proposal_status?: string | null;
  proposal_payment_enabled?: boolean | number | null;
  proposal_platform_fee_cents?: number | null;
  proposal_can_manage?: boolean | number | null;
  proposal_can_delete?: boolean | number | null;
  proposal_created_at?: Date | string | null;
}

export class ChatRepository {
  private escapeSql(str: string): string {
    return str.replace(/'/g, "''");
  }

  public async getMessages(
    conversationId: string,
    currentUserId?: number,
  ): Promise<IChatMessage[]> {
    const cleanConvId = this.escapeSql(conversationId);
    if (currentUserId) {
      const parts = conversationId.split('_').map(Number);
      if (!parts.includes(currentUserId)) {
        // Se não estiver nos IDs da conversa, restringe acesso
        const isParticipant: { message_id: number }[] =
          await prisma.$queryRawUnsafe(
            `SELECT TOP 1 message_id FROM chat_messages 
           WHERE conversation_id = '${cleanConvId}' AND (sender_id = ${currentUserId} OR receiver_id = ${currentUserId})`,
          );
        if (isParticipant.length === 0) {
          return [];
        }
      }
    }

    const rows: ChatRow[] = await prisma.$queryRawUnsafe(
      `SELECT 
         m.message_id,
         m.conversation_id,
         m.sender_id,
         m.receiver_id,
         m.sender_role,
         m.text,
         m.attachments_json,
         m.proposal_id,
         m.is_read,
         m.created_at,
         u_sender.username as sender_name,
         co.custom_order_id,
         co.title as proposal_title,
         co.category as proposal_category,
         co.description as proposal_description,
         co.budget as proposal_budget,
         co.currency as proposal_currency,
         co.deadline_days as proposal_deadline_days,
         co.reference_images as proposal_reference_images,
         co.status as proposal_status,
         co.payment_enabled as proposal_payment_enabled,
         co.platform_fee_cents as proposal_platform_fee_cents,
         CASE WHEN co.status = 'pending' AND co.deposit_session_id IS NULL
           AND co.balance_session_id IS NULL AND m.sender_role = 'seller' AND m.sender_id = co.seller_id THEN 1 ELSE 0 END AS proposal_can_manage,
         CASE WHEN m.sender_role = 'seller' AND m.sender_id = co.seller_id AND co.status <> 'cancelled'
           AND NOT (co.payment_enabled = 1 AND co.status IN ('in_progress', 'delivered', 'balance_paid', 'release_pending', 'completed'))
           THEN 1 ELSE 0 END AS proposal_can_delete,
         co.created_at as proposal_created_at
       FROM chat_messages m
       LEFT JOIN users u_sender ON m.sender_id = u_sender.user_id
       LEFT JOIN custom_orders co ON m.proposal_id = co.custom_order_id
       WHERE m.conversation_id = '${cleanConvId}'
         AND (co.status IS NULL OR co.status <> 'cancelled')
       ORDER BY m.created_at ASC`,
    );

    return rows.map((r) => this.mapRowToMessage(r));
  }

  public async saveMessage(dto: ISendMessageDTO): Promise<IChatMessage> {
    const receiverId = dto.receiver_id ?? null;
    const proposal = dto.proposal;
    const attachments = dto.attachments?.length
      ? JSON.stringify(dto.attachments)
      : null;

    return prisma.$transaction(async (tx) => {
      let proposalId: number | null = null;

      if (proposal) {
        const [existing] = await tx.$queryRaw<ChatRow[]>`
          SELECT m.*, co.title AS proposal_title, co.category AS proposal_category,
                 co.description AS proposal_description, co.budget AS proposal_budget,
                 co.currency AS proposal_currency, co.deadline_days AS proposal_deadline_days,
                 co.reference_images AS proposal_reference_images, co.status AS proposal_status,
                 co.created_at AS proposal_created_at, co.payment_enabled AS proposal_payment_enabled,
                 CASE WHEN co.status = 'pending' AND co.deposit_session_id IS NULL
                   AND co.balance_session_id IS NULL THEN 1 ELSE 0 END AS proposal_can_manage
          FROM chat_messages m WITH (UPDLOCK, HOLDLOCK)
          INNER JOIN custom_orders co ON co.custom_order_id = m.proposal_id
          WHERE m.conversation_id = ${dto.conversation_id} AND m.sender_id = ${dto.sender_id}
            AND m.proposal_request_id = ${proposal.id}
        `;
        if (existing?.proposal_status === 'cancelled')
          throw AppError.conflict('Esta proposta foi excluída.');
        if (existing)
          return this.mapRowToMessage({
            ...existing,
            sender_name: dto.sender_name,
          });

        const buyerId = receiverId;
        const sellerId = dto.sender_id;
        const references = proposal.referenceImages?.length
          ? JSON.stringify(proposal.referenceImages)
          : null;

        const [inserted] = await tx.$queryRaw<{ custom_order_id: number }[]>`
          INSERT INTO custom_orders (
            buyer_id, seller_id, title, category, description, budget, currency, deadline_days,
            reference_images, contact_method, status, payment_enabled, created_at, updated_at
          )
          OUTPUT INSERTED.custom_order_id
          VALUES (
            ${buyerId}, ${sellerId}, ${proposal.title}, ${proposal.category || 'model_3d'},
            ${proposal.description}, ${proposal.budget}, 'BRL', ${proposal.deadlineDays},
            ${references}, 'chat', 'pending', 1, GETDATE(), GETDATE()
          )
        `;
        if (!inserted) throw new Error('A proposta não foi gravada.');
        proposalId = inserted.custom_order_id;
      }

      const insertedMsg = await tx.$queryRaw<ChatRow[]>`
        INSERT INTO chat_messages (
          conversation_id, sender_id, receiver_id, sender_role, text, attachments_json,
          proposal_id, proposal_request_id, is_read, created_at
        )
        OUTPUT INSERTED.*
        VALUES (
          ${dto.conversation_id}, ${dto.sender_id}, ${receiverId}, ${dto.sender_role}, ${dto.text || null},
          ${attachments}, ${proposalId}, ${proposal?.id ?? null}, 0, GETDATE()
        )
      `;

      const row = insertedMsg[0];
      if (!row) throw new Error('A mensagem não foi gravada.');
      return {
        id: `msg_${row.message_id}`,
        conversationId: row.conversation_id,
        senderId: row.sender_id,
        senderName: dto.sender_name,
        senderRole: row.sender_role,
        text: row.text || undefined,
        attachments: dto.attachments,
        proposal:
          dto.proposal && proposalId
            ? {
                ...dto.proposal,
                id: String(proposalId),
                status: 'pending',
                paymentEnabled: true,
                canManage: true,
                canDelete: true,
              }
            : undefined,
        createdAt: row.created_at
          ? new Date(row.created_at).toISOString()
          : new Date().toISOString(),
      };
    });
  }

  public async listConversations(
    userId?: number,
  ): Promise<IChatConversationSummary[]> {
    if (!userId) {
      // Se não houver userId, retorna lista geral agrupada com segurança
      const rows: { conversation_id: string }[] = await prisma.$queryRawUnsafe(
        `SELECT DISTINCT TOP 30 conversation_id FROM chat_messages ORDER BY conversation_id DESC`,
      );
      if (rows.length === 0) return [];
      const summaries: IChatConversationSummary[] = [];
      for (const r of rows) {
        const msgs = await this.getMessages(r.conversation_id);
        if (msgs.length > 0) {
          const last = msgs[msgs.length - 1];
          if (last) {
            const parts = r.conversation_id.split('_').map(Number);
            summaries.push({
              conversationId: r.conversation_id,
              clientId: parts[0] || 1,
              clientName: 'Cliente',
              sellerId: parts[1] || 1,
              sellerName: 'Vendedor',
              lastMessage: last.text || 'Mensagem enviada',
              lastMessageAt: last.createdAt,
              proposal: last.proposal,
              unreadCount: 0,
            });
          }
        }
      }
      return summaries;
    }

    // Consulta SQL altamente otimizada e segura vinculada ao banco de dados SQL Server
    const rows: ChatRow[] = await prisma.$queryRawUnsafe(
      `SELECT 
         m.conversation_id,
         m.sender_id,
         m.receiver_id,
         m.sender_role,
         m.text,
         m.attachments_json,
         m.proposal_id,
         m.created_at,
         u_sender.username as sender_name,
         u_receiver.username as receiver_name,
         u_other.user_id as other_user_id,
         u_other.username as other_username,
         u_other.avatar_url as other_avatar,
         u_other.role as other_role,
         (SELECT MAX(incoming.message_id) FROM chat_messages incoming
          WHERE incoming.conversation_id = m.conversation_id AND incoming.receiver_id = ${userId}
            AND NOT EXISTS (SELECT 1 FROM custom_orders removed WHERE removed.custom_order_id = incoming.proposal_id
              AND removed.status = 'cancelled')) AS last_incoming_message_id,
         co.custom_order_id,
         co.title as proposal_title,
         co.category as proposal_category,
         co.description as proposal_description,
         co.budget as proposal_budget,
         co.currency as proposal_currency,
         co.deadline_days as proposal_deadline_days,
         co.status as proposal_status,
         co.payment_enabled as proposal_payment_enabled,
         co.created_at as proposal_created_at
       FROM chat_messages m
       INNER JOIN (
         SELECT conversation_id, MAX(message_id) as max_id
         FROM chat_messages
         WHERE (sender_id = ${userId} OR receiver_id = ${userId})
           AND NOT EXISTS (SELECT 1 FROM custom_orders removed WHERE removed.custom_order_id = chat_messages.proposal_id
             AND removed.status = 'cancelled')
         GROUP BY conversation_id
       ) latest ON m.message_id = latest.max_id
       LEFT JOIN users u_sender ON m.sender_id = u_sender.user_id
       LEFT JOIN users u_receiver ON m.receiver_id = u_receiver.user_id
       LEFT JOIN users u_other ON u_other.user_id = (CASE WHEN m.sender_id = ${userId} THEN m.receiver_id ELSE m.sender_id END)
       LEFT JOIN custom_orders co ON m.proposal_id = co.custom_order_id
       ORDER BY m.created_at DESC`,
    );

    return rows.map((r) => {
      let attachments: IChatAttachment[] = [];
      if (r.attachments_json) {
        try {
          attachments = JSON.parse(r.attachments_json);
        } catch {
          /* JSON inválido: mantém o valor padrão */
        }
      }

      let lastMessagePreview = r.text || '';
      if (!lastMessagePreview && attachments.length > 0 && attachments[0]) {
        lastMessagePreview = `📎 ${attachments[0].name}`;
      } else if (r.proposal_title) {
        lastMessagePreview = `✨ Proposta: ${r.proposal_title}`;
      }

      const isUserSender = r.sender_id === userId;
      const isUserSeller = isUserSender
        ? r.sender_role === 'seller'
        : r.sender_role === 'buyer';

      const clientId = isUserSeller ? r.other_user_id : userId;
      const clientName = isUserSeller
        ? r.other_username || 'Cliente'
        : (isUserSender ? r.sender_name : r.receiver_name) || 'Cliente';

      const sellerId = isUserSeller ? userId : r.other_user_id;
      const sellerName = isUserSeller
        ? (isUserSender ? r.sender_name : r.receiver_name) || 'Vendedor'
        : r.other_username || 'Vendedor';

      let proposal: IChatCustomOrderProposal | undefined = undefined;
      if (r.custom_order_id) {
        proposal = {
          id: String(r.custom_order_id),
          title: r.proposal_title || 'Pedido Personalizado',
          category: r.proposal_category || 'model_3d',
          description: r.proposal_description || '',
          budget: r.proposal_budget ? Number(r.proposal_budget) : 0,
          currency: r.proposal_currency || 'BRL',
          deadlineDays: r.proposal_deadline_days || 7,
          referenceImages: [],
          status: (r.proposal_status ||
            'pending') as IChatCustomOrderProposal['status'],
          paymentEnabled: Boolean(r.proposal_payment_enabled),
          createdAt: r.proposal_created_at
            ? new Date(r.proposal_created_at).toISOString()
            : new Date().toISOString(),
        };
      }

      return {
        conversationId: r.conversation_id,
        clientId,
        clientName,
        clientAvatar: isUserSeller ? (r.other_avatar ?? undefined) : undefined,
        sellerId,
        sellerName,
        sellerAvatar: !isUserSeller ? (r.other_avatar ?? undefined) : undefined,
        lastMessage: lastMessagePreview || 'Mensagem enviada',
        lastIncomingMessageId: Number(r.last_incoming_message_id ?? 0),
        lastMessageAt: r.created_at
          ? new Date(r.created_at).toISOString()
          : new Date().toISOString(),
        proposal,
        unreadCount: 0,
      };
    });
  }

  public async changeProposal(
    conversationId: string,
    id: number,
    sellerId: number,
    details: ChatProposalDetails | null,
  ) {
    const ownership = {
      conversation_id: conversationId,
      sender_id: sellerId,
      sender_role: 'seller',
    };
    return prisma.$transaction(async (tx) => {
      const changed = await tx.customOrder.updateMany({
        where: {
          custom_order_id: id,
          seller_id: sellerId,
          status: 'pending',
          deposit_session_id: null,
          balance_session_id: null,
          seller: { status: 'active', role: { in: ['creator', 'admin'] } },
          chat_messages: { some: ownership },
        },
        data: details
          ? {
              title: details.title.trim(),
              category: details.category.trim(),
              description: details.description.trim(),
              budget: details.budget,
              deadline_days: details.deadlineDays,
              reference_images: details.referenceImages.length
                ? JSON.stringify(details.referenceImages)
                : null,
            }
          : { status: 'cancelled' },
      });
      if (changed.count && details) {
        const title = details.title
          .trim()
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        await tx.chatMessage.updateMany({
          where: { ...ownership, proposal_id: id },
          data: {
            text: `✨ Proposta de pedido enviada pelo criador: "${title}"`,
          },
        });
      }
      return changed.count > 0;
    });
  }

  /** Proposta enviada pelo vendedor nesta conversa, para conferir se pode ser excluída. */
  public async findSellerProposal(
    conversationId: string,
    id: number,
    sellerId: number,
  ) {
    return prisma.customOrder.findFirst({
      where: {
        custom_order_id: id,
        seller_id: sellerId,
        seller: { status: 'active', role: { in: ['creator', 'admin'] } },
        chat_messages: {
          some: {
            conversation_id: conversationId,
            sender_id: sellerId,
            sender_role: 'seller',
          },
        },
      },
      select: {
        status: true,
        payment_enabled: true,
        deposit_session_id: true,
        balance_session_id: true,
      },
    });
  }

  /**
   * Exclui (oculta do chat) a proposta, desde que ela continue no mesmo estado conferido antes.
   * O registro é mantido como "cancelled" para preservar o vínculo com cobranças já abertas.
   */
  public async cancelProposal(
    id: number,
    expected: {
      status: string;
      deposit_session_id: string | null;
      balance_session_id: string | null;
    },
  ) {
    const { count } = await prisma.customOrder.updateMany({
      where: { custom_order_id: id, ...expected },
      data: { status: 'cancelled' },
    });
    return count > 0;
  }

  public async updateProposalStatus(
    conversationId: string,
    proposalId: string,
    status: IChatCustomOrderProposal['status'],
    userId: number,
  ): Promise<boolean> {
    const id = Number(proposalId);
    if (!Number.isSafeInteger(id) || id <= 0) return false;

    const count = await prisma.$executeRaw`
      UPDATE custom_orders SET status = ${status}, updated_at = GETDATE()
      WHERE custom_order_id = ${id}
        AND EXISTS (SELECT 1 FROM chat_messages WHERE proposal_id = ${id} AND conversation_id = ${conversationId})
        AND seller_id = ${userId}
        AND (
          (payment_enabled = 1 AND status = 'in_progress' AND ${status} = 'delivered')
          OR (payment_enabled = 0 AND ${status} IN ('accepted', 'in_progress', 'completed', 'rejected'))
        )
    `;
    return count > 0;
  }

  public async deleteConversation(
    conversationId: string,
    currentUserId: number,
  ): Promise<boolean> {
    const count = await prisma.$executeRaw`
      DELETE FROM chat_messages
      WHERE conversation_id = ${conversationId}
        AND (sender_id = ${currentUserId} OR receiver_id = ${currentUserId})
        AND NOT EXISTS (
          SELECT 1 FROM chat_messages history
          INNER JOIN custom_orders proposal ON proposal.custom_order_id = history.proposal_id
          WHERE history.conversation_id = ${conversationId} AND proposal.payment_enabled = 1
        )
    `;
    return count > 0;
  }

  private mapRowToMessage(r: ChatRow): IChatMessage {
    let attachments: IChatAttachment[] | undefined = undefined;
    if (r.attachments_json) {
      try {
        attachments = JSON.parse(r.attachments_json);
      } catch {
        /* JSON inválido: mantém o valor padrão */
      }
    }

    let proposal: IChatCustomOrderProposal | undefined = undefined;
    if (r.proposal_id || r.custom_order_id) {
      let refImgs: string[] = [];
      if (r.proposal_reference_images) {
        try {
          refImgs =
            typeof r.proposal_reference_images === 'string'
              ? JSON.parse(r.proposal_reference_images)
              : r.proposal_reference_images;
        } catch {
          /* JSON inválido: mantém o valor padrão */
        }
      }

      proposal = {
        id: String(r.proposal_id || r.custom_order_id),
        title: r.proposal_title || 'Pedido Personalizado',
        category: r.proposal_category || 'model_3d',
        description: r.proposal_description || '',
        budget: r.proposal_budget ? Number(r.proposal_budget) : 0,
        currency: r.proposal_currency || 'BRL',
        deadlineDays: r.proposal_deadline_days || 7,
        referenceImages: Array.isArray(refImgs) ? refImgs : [],
        status: (r.proposal_status ||
          'pending') as IChatCustomOrderProposal['status'],
        paymentEnabled: Boolean(r.proposal_payment_enabled),
        platformFeeCents: r.proposal_platform_fee_cents ?? null,
        canManage: Boolean(r.proposal_can_manage),
        canDelete: Boolean(r.proposal_can_delete),
        createdAt: r.proposal_created_at
          ? new Date(r.proposal_created_at).toISOString()
          : new Date().toISOString(),
      };
    }

    return {
      id: `msg_${r.message_id}`,
      conversationId: r.conversation_id,
      senderId: r.sender_id,
      senderName:
        r.sender_name || (r.sender_role === 'seller' ? 'Criador' : 'Cliente'),
      senderRole: r.sender_role,
      text: r.text || undefined,
      attachments,
      proposal,
      createdAt: r.created_at
        ? new Date(r.created_at).toISOString()
        : new Date().toISOString(),
    };
  }

  public async getUserClientInfo(userId: number) {
    const user = await prisma.user.findUnique({
      where: { user_id: userId },
      select: {
        user_id: true,
        username: true,
        email: true,
        avatar_url: true,
        role: true,
        status: true,
        bio: true,
        created_at: true,
      },
    });

    if (!user) return null;

    // Quantidade de compras e pedidos completados na plataforma
    const ordersCount = await prisma.order.count({
      where: {
        buyer_id: userId,
        status: 'completed',
      },
    });

    // Total gasto em compras na plataforma
    const ordersTotal = await prisma.order.aggregate({
      where: {
        buyer_id: userId,
        status: 'completed',
      },
      _sum: {
        total_price: true,
      },
    });

    const customOrdersCount = await prisma.customOrder.count({
      where: {
        buyer_id: userId,
      },
    });

    return {
      ...user,
      stats: {
        orders_count: ordersCount,
        total_spent: ordersTotal._sum.total_price
          ? Number(ordersTotal._sum.total_price)
          : 0,
        custom_orders_count: customOrdersCount,
      },
    };
  }
}
