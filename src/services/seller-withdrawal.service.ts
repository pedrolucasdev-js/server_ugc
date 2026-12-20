import { createHmac, randomUUID } from 'node:crypto';
import { AppError } from '../errors/app-error.js';
import { AsaasError, asaas, decryptKey, encryptionKey } from '../lib/asaas.js';
import { decryptField, encryptField } from '../lib/field-encryption.js';
import { prisma } from '../lib/prisma.js';
import { asaasSellerAccounts } from '../repositories/asaas-seller-account.repository.js';
import { HashUtil } from '../utils/hash.util.js';
import { createRateLimiter } from '../utils/rate-limit.js';

/**
 * Saque do vendedor: transferência Pix da subconta Asaas do vendedor para a chave Pix
 * cadastrada no perfil. O destino nunca vem do pedido de saque, só do perfil, e cada saque
 * exige a senha da conta. O registro é gravado antes da chamada ao Asaas e um índice único
 * filtrado impede dois saques em andamento ao mesmo tempo.
 */

export type PixKeyType = 'CPF' | 'CNPJ' | 'EMAIL' | 'PHONE' | 'EVP';
export type WithdrawalStatus =
  'requested' | 'processing' | 'done' | 'failed' | 'cancelled';
/** pix_key: chave cadastrada na Carteira. account_holder: Pix para o CPF/CNPJ do titular da conta Asaas. */
export type WithdrawalDestination = 'pix_key' | 'account_holder';

const passwordLimit = createRateLimiter(
  5,
  15 * 60_000,
  'Muitas tentativas de saque. Aguarde 15 minutos e tente de novo.',
);
const dailyLimit = createRateLimiter(
  5,
  24 * 60 * 60_000,
  'Limite de 5 pedidos de saque por dia atingido.',
);

const OPEN: WithdrawalStatus[] = ['requested', 'processing'];
/** Pedido sem confirmação do Asaas há mais que isso é conferido na lista de transferências. */
const UNCONFIRMED_AFTER_MS = 2 * 60_000;
/** Depois disso, sem transferência correspondente no Asaas, o pedido é encerrado como falho. */
const ABANDONED_AFTER_MS = 30 * 60_000;

export function minWithdrawalCents() {
  const value = Number(process.env.SELLER_WITHDRAWAL_MIN_CENTS ?? 1000);
  return Number.isSafeInteger(value) && value > 0 ? value : 1000;
}

function environment() {
  return process.env.ASAAS_ENV === 'sandbox' ? 'sandbox' : 'production';
}

function isValidCpf(digits: string) {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i++)
      sum += Number(digits[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return (rest === 10 ? 0 : rest) === Number(digits[length]);
  };
  return check(9) && check(10);
}

function isValidCnpj(digits: string) {
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false;
  const check = (length: number) => {
    const weights =
      length === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce(
      (acc, weight, i) => acc + Number(digits[i]) * weight,
      0,
    );
    const rest = sum % 11;
    return (rest < 2 ? 0 : 11 - rest) === Number(digits[length]);
  };
  return check(12) && check(13);
}

/** Normaliza a chave Pix do perfil e descobre o tipo. Retorna null se não for uma chave válida. */
export function parsePixKey(
  raw: string | null | undefined,
): { key: string; type: PixKeyType } | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value))
    return { key: value.toLowerCase(), type: 'EVP' };
  if (/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 77)
    return { key: value.toLowerCase(), type: 'EMAIL' };
  const digits = value.replace(/[\s.()/+-]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  if (value.startsWith('+')) {
    return /^55\d{10,11}$/.test(digits)
      ? { key: '+' + digits, type: 'PHONE' }
      : null;
  }
  if (isValidCnpj(digits)) return { key: digits, type: 'CNPJ' };
  if (isValidCpf(digits)) return { key: digits, type: 'CPF' };
  if (/^\d{10,11}$/.test(digits)) return { key: '+55' + digits, type: 'PHONE' };
  if (/^55\d{10,11}$/.test(digits)) return { key: '+' + digits, type: 'PHONE' };
  return null;
}

/**
 * Impressão digital da chave de destino (HMAC, não reversível). O webhook de validação de saque
 * compara com a chave que o Asaas informa, sem precisar guardar a chave em texto.
 */
export function destinationHash(key: string) {
  return createHmac('sha256', encryptionKey())
    .update('pix-destination:' + key)
    .digest('hex');
}

/** Mostra só o necessário para o vendedor reconhecer a chave. */
export function maskPixKey({ key, type }: { key: string; type: PixKeyType }) {
  switch (type) {
    case 'CPF':
      return `***.${key.slice(3, 6)}.${key.slice(6, 9)}-**`;
    case 'CNPJ':
      return `**.${key.slice(2, 5)}.${key.slice(5, 8)}/****-**`;
    case 'PHONE':
      return `(${key.slice(3, 5)}) *****-${key.slice(-4)}`;
    case 'EMAIL': {
      const [name = '', domain = ''] = key.split('@');
      return `${name.slice(0, 2)}${'*'.repeat(Math.max(1, Math.min(6, name.length - 2)))}@${domain}`;
    }
    case 'EVP':
      return `${key.slice(0, 8)}-****-****-****-${key.slice(-4)}`;
  }
}

/** Status de transferência do Asaas → status do saque. */
export function mapTransferStatus(
  status: string | undefined,
): WithdrawalStatus {
  switch (status) {
    case 'DONE':
      return 'done';
    case 'FAILED':
      return 'failed';
    case 'CANCELLED':
      return 'cancelled';
    default:
      return 'processing';
  }
}

type AsaasTransfer = {
  id: string;
  status?: string;
  value?: number;
  externalReference?: string | null;
  failReason?: string | null;
};

async function loadSeller(userId: number) {
  const user = await prisma.user.findUnique({
    where: { user_id: userId },
    select: {
      user_id: true,
      role: true,
      status: true,
      password_hash: true,
      pix_key: true,
    },
  });
  if (
    !user ||
    user.status !== 'active' ||
    !['creator', 'admin'].includes(user.role)
  )
    throw AppError.forbidden();
  return user;
}

async function sellerKey(userId: number) {
  const account = await asaasSellerAccounts().findUnique({
    where: { user_id: userId },
  });
  return account?.encrypted_key ? decryptKey(account.encrypted_key) : null;
}

function readPix(encrypted: string | null) {
  try {
    return parsePixKey(decryptField(encrypted));
  } catch {
    return null;
  }
}

function toCents(value: unknown) {
  const cents = typeof value === 'number' ? Math.round(value * 100) : NaN;
  if (!Number.isSafeInteger(cents))
    throw new AppError('Não foi possível conferir o saldo no Asaas.', 502);
  return cents;
}

function failureText(reason: string | null | undefined) {
  return reason ? reason.slice(0, 300) : null;
}

async function applyTransfer(withdrawalId: number, transfer: AsaasTransfer) {
  const status = mapTransferStatus(transfer.status);
  return prisma.sellerWithdrawal.update({
    where: { withdrawal_id: withdrawalId },
    data: {
      asaas_transfer_id: transfer.id,
      status,
      failure_reason:
        status === 'failed' || status === 'cancelled'
          ? (failureText(transfer.failReason) ??
            'Transferência não concluída pelo Asaas.')
          : null,
      completed_at: status === 'done' ? new Date() : null,
    },
  });
}

/** Procura no Asaas uma transferência com a referência do saque (pedido sem resposta). */
async function findTransferByReference(key: string, reference: string) {
  for (let offset = 0, page = 0; page < 5; page++) {
    const result = await asaas<{ data: AsaasTransfer[]; hasMore: boolean }>(
      `/transfers?limit=100&offset=${offset}`,
      key,
    );
    const match = result?.data?.find(
      (transfer) => transfer.externalReference === reference,
    );
    if (match) return match;
    if (!result?.hasMore || !result.data?.length) return null;
    offset += result.data.length;
  }
  return null;
}

/** Atualiza os saques em aberto consultando o Asaas. Erros de consulta não derrubam a listagem. */
async function reconcile(userId: number, key: string) {
  const open = await prisma.sellerWithdrawal.findMany({
    where: {
      user_id: userId,
      environment: environment(),
      status: { in: OPEN },
    },
    orderBy: { requested_at: 'desc' },
    take: 10,
  });
  for (const withdrawal of open) {
    try {
      if (withdrawal.asaas_transfer_id) {
        const transfer = await asaas<AsaasTransfer>(
          `/transfers/${encodeURIComponent(withdrawal.asaas_transfer_id)}`,
          key,
        );
        if (transfer?.id)
          await applyTransfer(withdrawal.withdrawal_id, transfer);
        continue;
      }
      const age = Date.now() - withdrawal.requested_at.getTime();
      if (age < UNCONFIRMED_AFTER_MS) continue;
      const transfer = await findTransferByReference(
        key,
        withdrawal.external_reference,
      );
      if (transfer) await applyTransfer(withdrawal.withdrawal_id, transfer);
      else if (age > ABANDONED_AFTER_MS) {
        await prisma.sellerWithdrawal.update({
          where: { withdrawal_id: withdrawal.withdrawal_id },
          data: {
            status: 'failed',
            failure_reason:
              'O Asaas não confirmou a transferência. Nenhum valor saiu da sua conta.',
          },
        });
      }
    } catch {
      // Mantém o status atual; a próxima consulta tenta de novo.
    }
  }
}

function present(withdrawal: {
  withdrawal_id: number;
  value_cents: number;
  status: string;
  pix_key_masked: string;
  failure_reason: string | null;
  requested_at: Date;
  completed_at: Date | null;
}) {
  return {
    id: withdrawal.withdrawal_id,
    value: withdrawal.value_cents / 100,
    status: withdrawal.status as WithdrawalStatus,
    pixKey: withdrawal.pix_key_masked,
    failureReason: withdrawal.failure_reason,
    requestedAt: withdrawal.requested_at.toISOString(),
    completedAt: withdrawal.completed_at?.toISOString() ?? null,
  };
}

/** CPF/CNPJ do titular da subconta Asaas, usado como chave Pix (mesmo dono da conta). */
async function holderPix(key: string) {
  try {
    const info = await asaas<{ cpfCnpj?: string }>(
      '/myAccount/commercialInfo/',
      key,
    );
    const parsed = parsePixKey(info?.cpfCnpj?.replace(/\D/g, ''));
    return parsed && (parsed.type === 'CPF' || parsed.type === 'CNPJ')
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function money(cents: number) {
  return `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`;
}

async function checkPassword(userId: number, password: string) {
  passwordLimit(userId);
  const user = await loadSeller(userId);
  if (!(await HashUtil.compare(password, user.password_hash))) {
    throw AppError.forbidden('Senha incorreta. Confira e tente de novo.');
  }
  return user;
}

export async function getSellerWithdrawals(userId: number) {
  const user = await loadSeller(userId);
  const key = await sellerKey(userId);
  const [holder] = await Promise.all([
    key ? holderPix(key) : null,
    key ? reconcile(userId, key) : null,
  ]);
  const pix = readPix(user.pix_key);
  const rows = await prisma.sellerWithdrawal.findMany({
    where: { user_id: userId, environment: environment() },
    orderBy: { requested_at: 'desc' },
    take: 50,
  });
  const withdrawn = rows
    .filter((row) => row.status === 'done')
    .reduce((acc, row) => acc + row.value_cents, 0);
  const inProgress = rows
    .filter((row) => OPEN.includes(row.status as WithdrawalStatus))
    .reduce((acc, row) => acc + row.value_cents, 0);
  return {
    accountReady: Boolean(key),
    pixKey: pix ? { masked: maskPixKey(pix), type: pix.type } : null,
    accountHolder: holder
      ? { masked: maskPixKey(holder), type: holder.type }
      : null,
    minValue: minWithdrawalCents() / 100,
    totals: { withdrawn: withdrawn / 100, inProgress: inProgress / 100 },
    withdrawals: rows.map(present),
  };
}

/** Cadastra ou troca a chave Pix de saque. Exige a senha e avisa o vendedor. */
export async function updateSellerPixKey(
  userId: number,
  input: { pixKey: string; password: string },
) {
  await checkPassword(userId, input.password);
  const pix = parsePixKey(input.pixKey);
  if (!pix) {
    throw AppError.badRequest(
      'Chave Pix inválida. Use CPF, CNPJ, e-mail, celular com DDD ou chave aleatória.',
    );
  }
  await prisma.user.update({
    where: { user_id: userId },
    data: { pix_key: encryptField(pix.key) ?? null },
  });
  const masked = maskPixKey(pix);
  await prisma.notification
    .create({
      data: {
        user_id: userId,
        type: 'system',
        title: 'Chave Pix de saque alterada',
        message: `A chave Pix de saque agora é ${masked}. Se não foi você, troque sua senha e fale com o suporte.`,
      },
    })
    .catch(() => undefined);
  return { masked, type: pix.type };
}

export async function requestSellerWithdrawal(
  userId: number,
  input: {
    valueCents: number;
    password: string;
    destination?: WithdrawalDestination;
  },
  ip?: string,
) {
  const user = await checkPassword(userId, input.password);
  const destination = input.destination ?? 'pix_key';

  const min = minWithdrawalCents();
  if (!Number.isSafeInteger(input.valueCents) || input.valueCents < min) {
    throw AppError.badRequest(`O valor mínimo para saque é ${money(min)}.`);
  }

  const key = await sellerKey(userId);
  if (!key)
    throw AppError.conflict(
      'Conclua o cadastro da conta de recebimento em Perfil antes de sacar.',
    );

  // O destino nunca vem do pedido: é a chave salva na Carteira ou o CPF/CNPJ do titular no Asaas.
  const pix =
    destination === 'account_holder'
      ? await holderPix(key)
      : readPix(user.pix_key);
  if (!pix) {
    throw AppError.badRequest(
      destination === 'account_holder'
        ? 'Não foi possível obter o CPF/CNPJ do titular da conta Asaas. Use uma chave Pix cadastrada.'
        : 'Cadastre uma chave Pix válida na Carteira antes de sacar.',
    );
  }

  const status = await asaas<{ general: string }>('/myAccount/status', key);
  if (status?.general !== 'APPROVED')
    throw AppError.conflict(
      'Sua conta de recebimento ainda está em verificação no Asaas.',
    );

  await reconcile(userId, key);
  const balance = toCents(
    (await asaas<{ balance: number }>('/finance/balance', key))?.balance,
  );
  if (input.valueCents > balance) {
    throw AppError.badRequest(
      `Saldo insuficiente. Disponível para saque: ${money(balance)}.`,
    );
  }

  dailyLimit(userId);
  const reference = `wd_${randomUUID()}`;
  const label =
    destination === 'account_holder'
      ? `Titular Asaas ${maskPixKey(pix)}`
      : maskPixKey(pix);
  let withdrawal;
  try {
    withdrawal = await prisma.sellerWithdrawal.create({
      data: {
        user_id: userId,
        environment: environment(),
        value_cents: input.valueCents,
        external_reference: reference,
        pix_key_masked: label.slice(0, 100),
        destination_hash: destinationHash(pix.key),
        requested_ip: ip?.slice(0, 64) ?? null,
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      throw AppError.conflict(
        'Já existe um saque sendo enviado. Aguarde a confirmação antes de pedir outro.',
      );
    }
    throw error;
  }

  let transfer: AsaasTransfer;
  try {
    transfer = await asaas<AsaasTransfer>('/transfers', key, {
      value: input.valueCents / 100,
      operationType: 'PIX',
      pixAddressKey: pix.key,
      pixAddressKeyType: pix.type,
      description: 'Saque de vendas - UGC Creator Devs',
      externalReference: reference,
    });
  } catch (error) {
    // Recusa clara do Asaas: nada foi transferido. Outros erros (rede, tempo esgotado) ficam
    // como "requested" e são conferidos pela referência na próxima consulta.
    if (
      error instanceof AsaasError &&
      [400, 401, 403, 404, 422].includes(error.providerStatus)
    ) {
      await prisma.sellerWithdrawal.update({
        where: { withdrawal_id: withdrawal.withdrawal_id },
        data: { status: 'failed', failure_reason: failureText(error.message) },
      });
      throw error;
    }
    throw new AppError(
      'O Asaas não respondeu a tempo. Seu saque está em conferência; atualize em alguns minutos antes de tentar de novo.',
      502,
    );
  }

  if (!transfer?.id) {
    throw new AppError(
      'O Asaas não confirmou a transferência. Seu saque está em conferência.',
      502,
    );
  }
  const saved = await applyTransfer(withdrawal.withdrawal_id, transfer);
  await prisma.notification
    .create({
      data: {
        user_id: userId,
        type: 'system',
        title: 'Saque solicitado',
        message: `Saque de ${money(input.valueCents)} enviado para ${label}. Se não foi você, troque sua senha e fale com o suporte.`,
      },
    })
    .catch(() => undefined);
  return present(saved);
}
