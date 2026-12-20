import { AppError } from '../errors/app-error.js';
import { prisma } from '../lib/prisma.js';

/**
 * Seguir vendedor (com aprovação).
 *
 * - O cliente pede para seguir; o pedido fica "pending" até o vendedor responder.
 * - "accepted": os dois podem trocar mensagens e o cliente pode abrir pedido personalizado.
 * - "rejected": o cliente pode pedir de novo depois de REQUEST_COOLDOWN_DAYS dias.
 * - "blocked": o cliente não consegue pedir de novo até o vendedor desbloquear.
 * - Remover o seguidor apaga o vínculo (o cliente pode pedir de novo).
 */
export type FollowStatus = 'pending' | 'accepted' | 'rejected' | 'blocked';
export type FollowAction = 'accept' | 'reject' | 'block' | 'unblock' | 'remove';

export const REQUEST_COOLDOWN_DAYS = 7;
export const MAX_PENDING_REQUESTS = 20;
export const MAX_INTRO_LENGTH = 300;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface FollowRow {
  follow_id: number;
  follower_id: number;
  seller_id: number;
  status: string;
  message: string | null;
  responded_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

/** Quando um cliente recusado pode pedir de novo (null = já pode). */
export function retryAvailableAt(
  row: Pick<FollowRow, 'status' | 'updated_at'>,
  now = new Date(),
): Date | null {
  if (row.status !== 'rejected') return null;
  const at = new Date(
    row.updated_at.getTime() + REQUEST_COOLDOWN_DAYS * DAY_MS,
  );
  return at > now ? at : null;
}

/** Próximo status para cada ação do vendedor (null = apagar o vínculo). */
export function nextStatusFor(
  action: FollowAction,
  current: string,
): FollowStatus | null {
  switch (action) {
    case 'accept':
      if (current !== 'pending' && current !== 'rejected') {
        throw AppError.conflict(
          'Só é possível aprovar pedidos pendentes ou recusados.',
        );
      }
      return 'accepted';
    case 'reject':
      if (current !== 'pending')
        throw AppError.conflict('Só é possível recusar pedidos pendentes.');
      return 'rejected';
    case 'block':
      return 'blocked';
    case 'unblock':
      if (current !== 'blocked')
        throw AppError.conflict('Este cliente não está bloqueado.');
      return null;
    case 'remove':
      if (current === 'blocked')
        throw AppError.conflict('Desbloqueie o cliente em vez de removê-lo.');
      return null;
  }
}

function sanitizeIntro(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string')
    throw AppError.badRequest('Mensagem de apresentação inválida.');
  const text = value.replace(/[<>]/g, '').trim();
  if (text.length > MAX_INTRO_LENGTH) {
    throw AppError.badRequest(
      `A apresentação deve ter no máximo ${MAX_INTRO_LENGTH} caracteres.`,
    );
  }
  return text || null;
}

async function requireActiveUser(userId: number) {
  const user = await prisma.user.findUnique({
    where: { user_id: userId },
    select: { user_id: true, role: true, status: true, masterrole: true },
  });
  if (!user || user.status !== 'active')
    throw AppError.forbidden('Conta sem acesso.');
  return user;
}

function isStaff(user: { role: string; masterrole: boolean }) {
  return user.role === 'admin' || user.masterrole;
}

/**
 * Quem envia (sender) pode mandar mensagem para quem recebe (receiver) se:
 * - quem envia é master/administrador (suporte da plataforma fala com qualquer um), ou
 * - existe um vínculo "accepted" entre os dois (o vendedor aprovou o cliente como seguidor).
 * Um vínculo "blocked" impede a conversa. Receber mensagem de um master não libera nada:
 * se o master também vende, o cliente precisa segui-lo e ser aprovado como em qualquer loja.
 */
export async function canUsersMessage(
  senderId: number,
  receiverId: number,
): Promise<boolean> {
  if (senderId === receiverId) return false;
  const [users, links] = await Promise.all([
    prisma.user.findMany({
      where: { user_id: { in: [senderId, receiverId] } },
      select: { user_id: true, role: true, masterrole: true, status: true },
    }),
    prisma.sellerFollow.findMany({
      where: {
        OR: [
          { follower_id: senderId, seller_id: receiverId },
          { follower_id: receiverId, seller_id: senderId },
        ],
      },
      select: { status: true },
    }),
  ]);
  if (users.length !== 2 || users.some((u) => u.status !== 'active'))
    return false;
  const sender = users.find((u) => u.user_id === senderId);
  if (sender && isStaff(sender)) return true;
  if (links.some((l) => l.status === 'blocked')) return false;
  return links.some((l) => l.status === 'accepted');
}

export async function requireCanMessage(senderId: number, receiverId: number) {
  if (!(await canUsersMessage(senderId, receiverId))) {
    throw AppError.forbidden(
      'Para conversar, o cliente precisa seguir o vendedor e ter o pedido aprovado.',
    );
  }
}

export async function getFollowStatus(followerId: number, sellerId: number) {
  const [row, followersCount, canMessage] = await Promise.all([
    prisma.sellerFollow.findUnique({
      where: {
        follower_id_seller_id: { follower_id: followerId, seller_id: sellerId },
      },
    }),
    prisma.sellerFollow.count({
      where: { seller_id: sellerId, status: 'accepted' },
    }),
    canUsersMessage(followerId, sellerId),
  ]);
  const retryAt = row ? retryAvailableAt(row) : null;
  return {
    // O cliente bloqueado vê apenas "indisponível", sem saber que foi bloqueado.
    status: (row?.status === 'blocked'
      ? 'unavailable'
      : (row?.status ?? 'none')) as
      Exclude<FollowStatus, 'blocked'> | 'unavailable' | 'none',
    requested_at: row?.created_at ?? null,
    retry_at: retryAt,
    can_message: canMessage,
    followers_count: followersCount,
  };
}

export async function requestFollow(
  followerId: number,
  sellerId: number,
  intro?: unknown,
) {
  if (!Number.isSafeInteger(sellerId) || sellerId <= 0)
    throw AppError.badRequest('Vendedor inválido.');
  if (followerId === sellerId)
    throw AppError.badRequest('Você não pode seguir a si mesmo.');

  await requireActiveUser(followerId);
  const seller = await prisma.user.findUnique({
    where: { user_id: sellerId },
    select: { role: true, status: true },
  });
  if (
    !seller ||
    seller.status !== 'active' ||
    (seller.role !== 'creator' && seller.role !== 'admin')
  ) {
    throw AppError.notFound('Vendedor não encontrado.');
  }

  const message = sanitizeIntro(intro);
  const existing = await prisma.sellerFollow.findUnique({
    where: {
      follower_id_seller_id: { follower_id: followerId, seller_id: sellerId },
    },
  });

  if (existing?.status === 'accepted' || existing?.status === 'pending') {
    return getFollowStatus(followerId, sellerId);
  }
  if (existing?.status === 'blocked') {
    throw AppError.forbidden('Não é possível seguir este vendedor no momento.');
  }
  if (existing) {
    const retryAt = retryAvailableAt(existing);
    if (retryAt) {
      throw AppError.conflict(
        `O vendedor não aprovou seu pedido. Você poderá pedir de novo em ${retryAt.toLocaleDateString('pt-BR')}.`,
      );
    }
  }

  const pending = await prisma.sellerFollow.count({
    where: { follower_id: followerId, status: 'pending' },
  });
  if (pending >= MAX_PENDING_REQUESTS) {
    throw AppError.conflict(
      `Você já tem ${MAX_PENDING_REQUESTS} pedidos aguardando resposta. Aguarde os vendedores responderem.`,
    );
  }

  if (existing) {
    await prisma.sellerFollow.update({
      where: { follow_id: existing.follow_id },
      data: {
        status: 'pending',
        message,
        responded_at: null,
        created_at: new Date(),
      },
    });
  } else {
    await prisma.sellerFollow.create({
      data: {
        follower_id: followerId,
        seller_id: sellerId,
        status: 'pending',
        message,
      },
    });
  }

  const follower = await prisma.user.findUnique({
    where: { user_id: followerId },
    select: { username: true },
  });
  await prisma.notification
    .create({
      data: {
        user_id: sellerId,
        title: 'Novo pedido para seguir você',
        message: `@${follower?.username ?? 'cliente'} quer seguir você e poder enviar mensagens. Aprove ou recuse em Seguidores.`,
        type: 'follow_request',
      },
    })
    .catch(() => undefined);

  return getFollowStatus(followerId, sellerId);
}

/** O cliente deixa de seguir. Um bloqueio continua valendo. */
export async function unfollow(followerId: number, sellerId: number) {
  await prisma.sellerFollow.deleteMany({
    where: {
      follower_id: followerId,
      seller_id: sellerId,
      status: { not: 'blocked' },
    },
  });
  return getFollowStatus(followerId, sellerId);
}

/**
 * Seguidores aprovados exibidos no perfil público do vendedor.
 * Só dados públicos (nome, foto e desde quando segue); a apresentação enviada
 * no pedido e o histórico de compras ficam visíveis apenas para o vendedor.
 */
export async function listPublicFollowers(
  sellerId: number,
  page = 1,
  pageSize = 24,
) {
  const where = {
    seller_id: sellerId,
    status: 'accepted',
    follower: { status: 'active' },
  };
  const [total, rows] = await Promise.all([
    prisma.sellerFollow.count({ where }),
    prisma.sellerFollow.findMany({
      where,
      orderBy: [{ responded_at: 'desc' }, { follow_id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        responded_at: true,
        created_at: true,
        follower: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            role: true,
          },
        },
      },
    }),
  ]);
  return {
    total,
    page,
    page_size: pageSize,
    followers: rows.map((row) => ({
      user_id: row.follower.user_id,
      username: row.follower.username,
      avatar_url: row.follower.avatar_url,
      is_seller:
        row.follower.role === 'creator' || row.follower.role === 'admin',
      following_since: row.responded_at ?? row.created_at,
    })),
  };
}

export async function listFollowers(sellerId: number, status: FollowStatus) {
  const rows = await prisma.sellerFollow.findMany({
    where: { seller_id: sellerId, status },
    orderBy: { created_at: 'desc' },
    take: 500,
    include: {
      follower: {
        select: {
          user_id: true,
          username: true,
          avatar_url: true,
          created_at: true,
          status: true,
        },
      },
    },
  });

  // Compras já feitas com este vendedor ajudam a decidir se aprova.
  const ids = rows.map((r) => r.follower_id);
  const purchases = ids.length
    ? await prisma.order.groupBy({
        by: ['buyer_id'],
        where: {
          buyer_id: { in: ids },
          status: 'completed',
          items: { some: { seller_id: sellerId } },
        },
        _count: { _all: true },
      })
    : [];
  const purchasesBy = new Map(
    purchases.map((p) => [p.buyer_id, p._count._all]),
  );

  return rows.map((r) => ({
    follow_id: r.follow_id,
    status: r.status,
    message: r.message,
    requested_at: r.created_at,
    responded_at: r.responded_at,
    follower: {
      user_id: r.follower.user_id,
      username: r.follower.username,
      avatar_url: r.follower.avatar_url,
      member_since: r.follower.created_at,
      account_status: r.follower.status,
      purchases_from_you: purchasesBy.get(r.follower_id) ?? 0,
    },
  }));
}

export async function countPendingFollowers(sellerId: number) {
  return prisma.sellerFollow.count({
    where: { seller_id: sellerId, status: 'pending' },
  });
}

export async function respondToFollower(
  sellerId: number,
  followerId: number,
  action: FollowAction,
) {
  const seller = await requireActiveUser(sellerId);
  if (seller.role !== 'creator' && seller.role !== 'admin')
    throw AppError.forbidden();
  if (
    !Number.isSafeInteger(followerId) ||
    followerId <= 0 ||
    followerId === sellerId
  ) {
    throw AppError.badRequest('Cliente inválido.');
  }

  const existing = await prisma.sellerFollow.findUnique({
    where: {
      follower_id_seller_id: { follower_id: followerId, seller_id: sellerId },
    },
  });

  // Bloquear também funciona para quem nunca pediu (ex.: spam por outro canal).
  if (!existing) {
    if (action !== 'block') throw AppError.notFound('Pedido não encontrado.');
    await prisma.sellerFollow.create({
      data: {
        follower_id: followerId,
        seller_id: sellerId,
        status: 'blocked',
        responded_at: new Date(),
      },
    });
    return { status: 'blocked' as const };
  }

  const next = nextStatusFor(action, existing.status);
  if (next === null) {
    await prisma.sellerFollow.delete({
      where: { follow_id: existing.follow_id },
    });
    return { status: 'none' as const };
  }

  await prisma.sellerFollow.update({
    where: { follow_id: existing.follow_id },
    data: { status: next, responded_at: new Date() },
  });

  if (next === 'accepted') {
    const sellerInfo = await prisma.user.findUnique({
      where: { user_id: sellerId },
      select: { username: true },
    });
    await prisma.notification
      .create({
        data: {
          user_id: followerId,
          title: 'Pedido para seguir aprovado',
          message: `@${sellerInfo?.username ?? 'O vendedor'} aprovou seu pedido. Agora você pode enviar mensagens.`,
          type: 'follow_accepted',
        },
      })
      .catch(() => undefined);
  }

  return { status: next };
}

export async function listFollowing(followerId: number) {
  const rows = await prisma.sellerFollow.findMany({
    where: { follower_id: followerId, status: { in: ['pending', 'accepted'] } },
    orderBy: { updated_at: 'desc' },
    include: {
      seller: { select: { user_id: true, username: true, avatar_url: true } },
    },
  });
  return rows.map((r) => ({
    status: r.status,
    requested_at: r.created_at,
    seller: r.seller,
  }));
}
