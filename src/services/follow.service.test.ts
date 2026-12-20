import { beforeEach, describe, expect, it, vi } from 'vitest';

const { users, links } = vi.hoisted(() => ({
  users: vi.fn(),
  links: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findMany: users },
    sellerFollow: { findMany: links },
  },
}));

import {
  canUsersMessage,
  nextStatusFor,
  retryAvailableAt,
  REQUEST_COOLDOWN_DAYS,
} from './follow.service.js';

const client = {
  user_id: 10,
  role: 'buyer',
  masterrole: false,
  status: 'active',
};
const seller = {
  user_id: 20,
  role: 'creator',
  masterrole: false,
  status: 'active',
};
const master = {
  user_id: 30,
  role: 'creator',
  masterrole: true,
  status: 'active',
};

beforeEach(() => {
  vi.resetAllMocks();
  users.mockResolvedValue([client, seller]);
  links.mockResolvedValue([]);
});

describe('quem pode trocar mensagens', () => {
  it('bloqueia sem vínculo e com pedido ainda pendente', async () => {
    expect(await canUsersMessage(10, 20)).toBe(false);
    links.mockResolvedValue([{ status: 'pending' }]);
    expect(await canUsersMessage(10, 20)).toBe(false);
  });

  it('libera quando o vendedor aprovou', async () => {
    links.mockResolvedValue([{ status: 'accepted' }]);
    expect(await canUsersMessage(10, 20)).toBe(true);
    expect(await canUsersMessage(20, 10)).toBe(true);
  });

  it('bloqueio vence a aprovação e conta inativa não conversa', async () => {
    links.mockResolvedValue([{ status: 'accepted' }, { status: 'blocked' }]);
    expect(await canUsersMessage(10, 20)).toBe(false);
    links.mockResolvedValue([{ status: 'accepted' }]);
    users.mockResolvedValue([{ ...client, status: 'suspended' }, seller]);
    expect(await canUsersMessage(10, 20)).toBe(false);
  });

  it('o master (suporte) envia para qualquer um', async () => {
    users.mockResolvedValue([client, master]);
    expect(await canUsersMessage(30, 10)).toBe(true);
  });

  it('cliente não envia para um master que também vende sem ser aprovado', async () => {
    users.mockResolvedValue([client, master]);
    expect(await canUsersMessage(10, 30)).toBe(false);
    links.mockResolvedValue([{ status: 'pending' }]);
    expect(await canUsersMessage(10, 30)).toBe(false);
    links.mockResolvedValue([{ status: 'accepted' }]);
    expect(await canUsersMessage(10, 30)).toBe(true);
  });

  it('ninguém conversa consigo mesmo', async () => {
    expect(await canUsersMessage(10, 10)).toBe(false);
  });
});

describe('respostas do vendedor', () => {
  it('aprova pendentes e recusados; recusa só pendentes', () => {
    expect(nextStatusFor('accept', 'pending')).toBe('accepted');
    expect(nextStatusFor('accept', 'rejected')).toBe('accepted');
    expect(() => nextStatusFor('accept', 'blocked')).toThrow();
    expect(nextStatusFor('reject', 'pending')).toBe('rejected');
    expect(() => nextStatusFor('reject', 'accepted')).toThrow();
  });

  it('remover apaga o vínculo, mas bloqueado só sai com desbloqueio', () => {
    expect(nextStatusFor('remove', 'accepted')).toBeNull();
    expect(() => nextStatusFor('remove', 'blocked')).toThrow();
    expect(nextStatusFor('unblock', 'blocked')).toBeNull();
    expect(nextStatusFor('block', 'accepted')).toBe('blocked');
  });

  it(`cliente recusado só pede de novo depois de ${REQUEST_COOLDOWN_DAYS} dias`, () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const yesterday = new Date('2026-12-09T12:00:00Z');
    const longAgo = new Date('2026-11-01T12:00:00Z');
    expect(
      retryAvailableAt({ status: 'rejected', updated_at: yesterday }, now),
    ).not.toBeNull();
    expect(
      retryAvailableAt({ status: 'rejected', updated_at: longAgo }, now),
    ).toBeNull();
    expect(
      retryAvailableAt({ status: 'pending', updated_at: yesterday }, now),
    ).toBeNull();
  });
});
