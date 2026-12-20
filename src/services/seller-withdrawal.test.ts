import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  asaas,
  findUser,
  findAccount,
  create,
  update,
  findMany,
  notify,
  compare,
  updateUser,
} = vi.hoisted(() => ({
  asaas: vi.fn(),
  findUser: vi.fn(),
  findAccount: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  findMany: vi.fn(),
  notify: vi.fn(),
  compare: vi.fn(),
  updateUser: vi.fn(),
}));

vi.mock('../lib/asaas.js', async () => {
  const { AppError } = await import('../errors/app-error.js');
  class AsaasError extends AppError {
    constructor(
      readonly providerStatus: number,
      message: string,
    ) {
      super(message, 400);
    }
  }
  return {
    asaas,
    AsaasError,
    decryptKey: () => 'seller-key',
    encryptionKey: () => Buffer.alloc(32, 1),
  };
});
vi.mock('../lib/field-encryption.js', () => ({
  decryptField: (value: string | null) => value,
  encryptField: (value: string) => `enc:${value}`,
}));
vi.mock('../utils/hash.util.js', () => ({ HashUtil: { compare } }));
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: findUser, update: updateUser },
    asaasSellerAccount: { findUnique: findAccount },
    asaasSandboxSellerAccount: { findUnique: findAccount },
    sellerWithdrawal: { create, update, findMany },
    notification: { create: notify },
  },
}));

import {
  parsePixKey,
  maskPixKey,
  mapTransferStatus,
  requestSellerWithdrawal,
  updateSellerPixKey,
} from './seller-withdrawal.service.js';
import { AsaasError } from '../lib/asaas.js';

let userId = 1;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('ASAAS_ENV', 'production');
  userId++; // limites de tentativa são por usuário e em memória
  findUser.mockResolvedValue({
    user_id: userId,
    role: 'creator',
    status: 'active',
    password_hash: 'hash',
    pix_key: 'vendedor@exemplo.com',
  });
  findAccount.mockResolvedValue({ encrypted_key: 'encrypted' });
  compare.mockResolvedValue(true);
  findMany.mockResolvedValue([]);
  notify.mockResolvedValue({});
  create.mockImplementation(({ data }) =>
    Promise.resolve({ withdrawal_id: 7, ...data }),
  );
  update.mockImplementation(({ data }) =>
    Promise.resolve({
      withdrawal_id: 7,
      value_cents: 5000,
      pix_key_masked: 've******@exemplo.com',
      failure_reason: null,
      requested_at: new Date(),
      completed_at: null,
      status: 'requested',
      ...data,
    }),
  );
  asaas.mockImplementation((path: string) => {
    if (path === '/myAccount/status')
      return Promise.resolve({ general: 'APPROVED' });
    if (path === '/finance/balance') return Promise.resolve({ balance: 120.5 });
    if (path === '/transfers')
      return Promise.resolve({ id: 'tra_1', status: 'PENDING' });
    if (path === '/myAccount/commercialInfo/')
      return Promise.resolve({ cpfCnpj: '529.982.247-25' });
    return Promise.reject(new Error('rota inesperada ' + path));
  });
});
afterEach(() => vi.unstubAllEnvs());

describe('chave Pix', () => {
  it('reconhece os tipos aceitos pelo Asaas', () => {
    expect(parsePixKey('529.982.247-25')).toEqual({
      key: '52998224725',
      type: 'CPF',
    });
    expect(parsePixKey('11.222.333/0001-81')).toEqual({
      key: '11222333000181',
      type: 'CNPJ',
    });
    expect(parsePixKey('Fulano@Email.com')).toEqual({
      key: 'fulano@email.com',
      type: 'EMAIL',
    });
    expect(parsePixKey('+55 (11) 98888-7777')).toEqual({
      key: '+5511988887777',
      type: 'PHONE',
    });
    expect(parsePixKey('(11) 98888-7777')).toEqual({
      key: '+5511988887777',
      type: 'PHONE',
    });
    expect(parsePixKey('123e4567-e89b-12d3-a456-426614174000')?.type).toBe(
      'EVP',
    );
    expect(parsePixKey('não é chave')).toBeNull();
    expect(parsePixKey('')).toBeNull();
  });

  it('mascara a chave para exibição', () => {
    expect(maskPixKey({ key: '52998224725', type: 'CPF' })).toBe(
      '***.982.247-**',
    );
    expect(maskPixKey({ key: '+5511988887777', type: 'PHONE' })).toBe(
      '(11) *****-7777',
    );
    expect(maskPixKey({ key: 'fulano@email.com', type: 'EMAIL' })).toBe(
      'fu****@email.com',
    );
  });

  it('traduz o status da transferência', () => {
    expect(mapTransferStatus('DONE')).toBe('done');
    expect(mapTransferStatus('BANK_PROCESSING')).toBe('processing');
    expect(mapTransferStatus('FAILED')).toBe('failed');
    expect(mapTransferStatus('CANCELLED')).toBe('cancelled');
  });
});

describe('pedido de saque', () => {
  it('grava o saque antes de transferir para a chave Pix do perfil', async () => {
    const result = await requestSellerWithdrawal(
      userId,
      { valueCents: 5000, password: 'certa' },
      '10.0.0.1',
    );
    const transferIndex = asaas.mock.calls.findIndex(
      ([path]) => path === '/transfers',
    );
    expect(create.mock.invocationCallOrder[0] ?? Infinity).toBeLessThan(
      asaas.mock.invocationCallOrder[transferIndex] ?? 0,
    );
    const transfer = asaas.mock.calls[transferIndex];
    expect(transfer?.[2]).toMatchObject({
      value: 50,
      operationType: 'PIX',
      pixAddressKey: 'vendedor@exemplo.com',
      pixAddressKeyType: 'EMAIL',
    });
    expect(transfer?.[2].externalReference).toBe(
      create.mock.calls[0]?.[0].data.external_reference,
    );
    expect(result).toMatchObject({ status: 'processing', value: 50 });
    expect(notify).toHaveBeenCalled();
  });

  it('recusa senha errada sem consultar o Asaas', async () => {
    compare.mockResolvedValue(false);
    await expect(
      requestSellerWithdrawal(userId, { valueCents: 5000, password: 'errada' }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(asaas).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('bloqueia após 5 tentativas em 15 minutos', async () => {
    compare.mockResolvedValue(false);
    for (let i = 0; i < 5; i++) {
      await expect(
        requestSellerWithdrawal(userId, { valueCents: 5000, password: 'x' }),
      ).rejects.toMatchObject({ statusCode: 403 });
    }
    await expect(
      requestSellerWithdrawal(userId, { valueCents: 5000, password: 'x' }),
    ).rejects.toMatchObject({ statusCode: 429 });
  });

  it('recusa valor acima do saldo e abaixo do mínimo', async () => {
    await expect(
      requestSellerWithdrawal(userId, { valueCents: 12051, password: 'certa' }),
    ).rejects.toThrow(/Saldo insuficiente/);
    await expect(
      requestSellerWithdrawal(userId, { valueCents: 500, password: 'certa' }),
    ).rejects.toThrow(/valor mínimo/);
    expect(create).not.toHaveBeenCalled();
  });

  it('exige chave Pix válida e conta aprovada', async () => {
    findUser.mockResolvedValue({
      user_id: userId,
      role: 'creator',
      status: 'active',
      password_hash: 'h',
      pix_key: null,
    });
    await expect(
      requestSellerWithdrawal(userId, { valueCents: 5000, password: 'certa' }),
    ).rejects.toThrow(/chave Pix/);
    findUser.mockResolvedValue({
      user_id: userId,
      role: 'creator',
      status: 'active',
      password_hash: 'h',
      pix_key: 'a@b.com',
    });
    asaas.mockResolvedValueOnce({ general: 'PENDING' });
    await expect(
      requestSellerWithdrawal(userId, { valueCents: 5000, password: 'certa' }),
    ).rejects.toThrow(/verificação/);
  });

  it('não permite comprador sacar', async () => {
    findUser.mockResolvedValue({
      user_id: userId,
      role: 'buyer',
      status: 'active',
      password_hash: 'h',
      pix_key: 'a@b.com',
    });
    await expect(
      requestSellerWithdrawal(userId, { valueCents: 5000, password: 'certa' }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('impede dois saques simultâneos', async () => {
    create.mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002' }),
    );
    await expect(
      requestSellerWithdrawal(userId, { valueCents: 5000, password: 'certa' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(asaas.mock.calls.some(([path]) => path === '/transfers')).toBe(
      false,
    );
  });

  it('marca como falho quando o Asaas recusa e mantém em conferência quando não responde', async () => {
    asaas.mockImplementation((path: string) => {
      if (path === '/myAccount/status')
        return Promise.resolve({ general: 'APPROVED' });
      if (path === '/finance/balance') return Promise.resolve({ balance: 100 });
      return Promise.reject(new AsaasError(400, 'Chave Pix inválida.'));
    });
    await expect(
      requestSellerWithdrawal(userId, { valueCents: 5000, password: 'certa' }),
    ).rejects.toThrow('Chave Pix inválida.');
    expect(update.mock.calls.at(-1)?.[0].data).toMatchObject({
      status: 'failed',
    });

    update.mockClear();
    asaas.mockImplementation((path: string) => {
      if (path === '/myAccount/status')
        return Promise.resolve({ general: 'APPROVED' });
      if (path === '/finance/balance') return Promise.resolve({ balance: 100 });
      return Promise.reject(new Error('timeout'));
    });
    await expect(
      requestSellerWithdrawal(userId, { valueCents: 5000, password: 'certa' }),
    ).rejects.toThrow(/conferência/);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('destino do saque', () => {
  it('envia para o CPF/CNPJ do titular da conta Asaas quando escolhido', async () => {
    await requestSellerWithdrawal(userId, {
      valueCents: 5000,
      password: 'certa',
      destination: 'account_holder',
    });
    const transfer = asaas.mock.calls.find(([path]) => path === '/transfers');
    expect(transfer?.[2]).toMatchObject({
      pixAddressKey: '52998224725',
      pixAddressKeyType: 'CPF',
    });
    expect(create.mock.calls[0]?.[0].data.pix_key_masked).toBe(
      'Titular Asaas ***.982.247-**',
    );
  });

  it('recusa o titular quando o Asaas não informa o documento', async () => {
    const original = asaas.getMockImplementation()!;
    asaas.mockImplementation((path: string, ...rest: unknown[]) =>
      path === '/myAccount/commercialInfo/'
        ? Promise.resolve({})
        : original(path, ...rest),
    );
    await expect(
      requestSellerWithdrawal(userId, {
        valueCents: 5000,
        password: 'certa',
        destination: 'account_holder',
      }),
    ).rejects.toThrow(/titular/);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('cadastro da chave Pix', () => {
  it('salva a chave criptografada e avisa o vendedor', async () => {
    const result = await updateSellerPixKey(userId, {
      pixKey: '(11) 98888-7777',
      password: 'certa',
    });
    expect(updateUser).toHaveBeenCalledWith({
      where: { user_id: userId },
      data: { pix_key: 'enc:+5511988887777' },
    });
    expect(result).toEqual({ masked: '(11) *****-7777', type: 'PHONE' });
    expect(notify).toHaveBeenCalled();
  });

  it('exige a senha e uma chave válida', async () => {
    compare.mockResolvedValue(false);
    await expect(
      updateSellerPixKey(userId, { pixKey: 'a@b.com', password: 'x' }),
    ).rejects.toMatchObject({ statusCode: 403 });
    compare.mockResolvedValue(true);
    await expect(
      updateSellerPixKey(userId, { pixKey: 'abc', password: 'certa' }),
    ).rejects.toThrow(/inválida/);
    expect(updateUser).not.toHaveBeenCalled();
  });
});
