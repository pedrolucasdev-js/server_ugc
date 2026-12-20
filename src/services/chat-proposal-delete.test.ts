import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatService } from './chat.service.js';
import type { ChatRepository } from '../repositories/chat.repository.js';

const { syncAsaasDepositPayment } = vi.hoisted(() => ({
  syncAsaasDepositPayment: vi.fn(),
}));
vi.mock('./asaas-proposal-payment.service.js', () => ({
  approveChatProposal: vi.fn(),
  syncAsaasDepositPayment,
  DEPOSIT_PAID_STATUSES: [
    'in_progress',
    'delivered',
    'balance_paid',
    'release_pending',
    'completed',
  ],
}));
vi.mock('../lib/prisma.js', () => ({ prisma: {} }));
vi.mock('./follow.service.js', () => ({ requireCanMessage: vi.fn() }));

const repository = { findSellerProposal: vi.fn(), cancelProposal: vi.fn() };
const service = new ChatService(repository as unknown as ChatRepository);
const proposal = {
  status: 'pending',
  payment_enabled: true,
  deposit_session_id: null,
  balance_session_id: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  repository.cancelProposal.mockResolvedValue(true);
});

describe('exclusão de propostas do chat', () => {
  it('exclui uma proposta sem sinal pago', async () => {
    repository.findSellerProposal.mockResolvedValue(proposal);
    await service.deleteProposal('1_2', '42', 2);
    expect(repository.cancelProposal).toHaveBeenCalledWith(42, {
      status: 'pending',
      deposit_session_id: null,
      balance_session_id: null,
    });
  });

  it('exclui propostas recusadas', async () => {
    repository.findSellerProposal.mockResolvedValue({
      ...proposal,
      status: 'rejected',
    });
    await service.deleteProposal('1_2', '42', 2);
    expect(repository.cancelProposal).toHaveBeenCalledOnce();
  });

  it.each([
    'in_progress',
    'delivered',
    'balance_paid',
    'release_pending',
    'completed',
  ])('bloqueia a exclusão com sinal pago (%s)', async (status) => {
    repository.findSellerProposal.mockResolvedValue({ ...proposal, status });
    await expect(service.deleteProposal('1_2', '42', 2)).rejects.toThrow(
      'sinal pago',
    );
    expect(repository.cancelProposal).not.toHaveBeenCalled();
  });

  it('consulta a cobrança aberta e bloqueia quando o sinal já foi pago', async () => {
    repository.findSellerProposal.mockResolvedValue({
      ...proposal,
      deposit_session_id: 'asaas:abc',
    });
    syncAsaasDepositPayment.mockResolvedValue(true);
    await expect(service.deleteProposal('1_2', '42', 2)).rejects.toThrow(
      'sinal pago',
    );
    expect(repository.cancelProposal).not.toHaveBeenCalled();
  });

  it('exclui com cobrança aberta que ainda não foi paga', async () => {
    repository.findSellerProposal.mockResolvedValue({
      ...proposal,
      deposit_session_id: 'asaas:abc',
    });
    syncAsaasDepositPayment.mockResolvedValue(false);
    await service.deleteProposal('1_2', '42', 2);
    expect(repository.cancelProposal).toHaveBeenCalledWith(
      42,
      expect.objectContaining({ deposit_session_id: 'asaas:abc' }),
    );
  });

  it('mantém o bloqueio para cobranças antigas do Stripe', async () => {
    repository.findSellerProposal.mockResolvedValue({
      ...proposal,
      deposit_session_id: 'cs_test_123',
    });
    await expect(service.deleteProposal('1_2', '42', 2)).rejects.toThrow(
      'ainda está aberto',
    );
    expect(syncAsaasDepositPayment).not.toHaveBeenCalled();
  });

  it('propostas sem pagamento podem ser excluídas em qualquer etapa', async () => {
    repository.findSellerProposal.mockResolvedValue({
      ...proposal,
      payment_enabled: false,
      status: 'in_progress',
    });
    await service.deleteProposal('1_2', '42', 2);
    expect(repository.cancelProposal).toHaveBeenCalledOnce();
  });

  it('recusa proposta de outro vendedor ou já excluída', async () => {
    repository.findSellerProposal.mockResolvedValue(null);
    await expect(service.deleteProposal('1_2', '42', 3)).rejects.toThrow(
      'não encontrada',
    );
  });
});
