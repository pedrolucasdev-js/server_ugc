export type ChatSenderRole = 'buyer' | 'seller';

export interface IChatAttachment {
  id: string;
  type: 'image' | 'file';
  url: string;
  name: string;
  format?: string;
  size?: number;
}

export interface IChatCustomOrderProposal {
  id: string;
  title: string;
  category: string;
  description: string;
  budget: number;
  currency: string;
  deadlineDays: number;
  referenceImages: string[];
  paymentEnabled?: boolean;
  /** Taxa da plataforma cobrada no sinal (centavos); null enquanto o sinal não foi gerado. */
  platformFeeCents?: number | null;
  canManage?: boolean;
  canDelete?: boolean;
  status:
    | 'delivered'
    | 'pending'
    | 'accepted'
    | 'in_progress'
    | 'balance_paid'
    | 'release_pending'
    | 'completed'
    | 'rejected';
  createdAt: string;
}

export type ChatProposalDetails = Pick<
  IChatCustomOrderProposal,
  | 'title'
  | 'category'
  | 'description'
  | 'budget'
  | 'currency'
  | 'deadlineDays'
  | 'referenceImages'
>;

export interface IChatMessage {
  id: string;
  conversationId: string;
  senderId: number;
  senderName: string;
  senderRole: ChatSenderRole;
  text?: string;
  attachments?: IChatAttachment[];
  proposal?: IChatCustomOrderProposal;
  createdAt: string;
}

export interface IChatConversationSummary {
  conversationId: string;
  clientId: number;
  clientName: string;
  clientAvatar?: string;
  sellerId: number;
  sellerName: string;
  sellerAvatar?: string;
  lastMessage: string;
  lastMessageAt: string;
  lastIncomingMessageId?: number;
  proposal?: IChatCustomOrderProposal;
  unreadCount?: number;
}

export interface ISendMessageDTO {
  conversation_id: string;
  sender_id: number;
  sender_name: string;
  sender_role: ChatSenderRole;
  receiver_id?: number;
  receiver_name?: string;
  text?: string;
  attachments?: IChatAttachment[];
  proposal?: IChatCustomOrderProposal;
}
