import { AppError } from '../errors/app-error.js';
import { asaas, decryptKey, getAsaasApiKey } from '../lib/asaas.js';
import { prisma } from '../lib/prisma.js';
import { asaasSellerAccounts } from '../repositories/asaas-seller-account.repository.js';

type Entry = { id: string; status: string };
type Split = Entry & { totalValue?: number | null };
type Transfer = Entry & { externalReference?: string; value?: number };
type Page<T> = { data: T[]; hasMore: boolean };

function cents(value: unknown): number {
  const amount = typeof value === 'number' ? Math.round(value * 100) : NaN;
  if (!Number.isSafeInteger(amount)) throw unavailable();
  return amount;
}

function unavailable() {
  return new AppError(
    'Não foi possível conciliar os valores com o Asaas.',
    502,
  );
}

async function readPages<T extends Entry>(
  path: string,
  key: string,
  visit: (entry: T) => void,
  isComplete = () => false,
) {
  const seen = new Set<string>();
  const separator = path.includes('?') ? '&' : '?';
  const limit = 100;
  let offset = 0;
  for (let pageIndex = 0; pageIndex < 50; pageIndex++) {
    const page = await asaas<Page<T>>(
      `${path}${separator}limit=${limit}&offset=${offset}`,
      key,
    );
    if (!Array.isArray(page?.data) || typeof page.hasMore !== 'boolean')
      throw unavailable();
    for (const entry of page.data) {
      if (typeof entry?.id !== 'string' || !entry.id) throw unavailable();
      if (!seen.has(entry.id)) {
        seen.add(entry.id);
        visit(entry);
      }
    }
    if (isComplete() || !page.hasMore) return;
    if (page.data.length === 0) throw unavailable();
    offset += page.data.length;
  }
  throw unavailable();
}

async function readSplits(key: string) {
  let received = 0;
  let pending = 0;
  let pendingWithoutAmount = 0;
  await readPages<Split>('/payments/splits/received', key, (split) => {
    if (split.status === 'DONE') received += cents(split.totalValue);
    if (split.status === 'AWAITING_CREDIT') {
      if (split.totalValue == null) pendingWithoutAmount++;
      else pending += cents(split.totalValue);
    }
  });
  return { received, pending, pendingWithoutAmount };
}

async function readProposalTransfers(sellerId: number) {
  const proposals = await prisma.customOrder.findMany({
    where: { seller_id: sellerId, asaas_transfer_reference: { not: null } },
    select: { asaas_transfer_reference: true },
  });
  const references = new Set(
    proposals.map((proposal) => proposal.asaas_transfer_reference!),
  );
  let received = 0;
  let pending = 0;
  if (references.size === 0)
    return { received, pending, pendingWithoutAmount: 0 };

  const key = getAsaasApiKey();
  if (!key) throw unavailable();
  await readPages<Transfer>(
    '/transfers?type=ASAAS_ACCOUNT',
    key,
    (transfer) => {
      if (
        !transfer.externalReference ||
        !references.delete(transfer.externalReference)
      )
        return;
      if (transfer.status === 'DONE') received += cents(transfer.value);
      if (
        ['PENDING', 'IN_BANK_PROCESSING', 'BLOCKED'].includes(transfer.status)
      ) {
        pending += cents(transfer.value);
      }
    },
    () => references.size === 0,
  );
  return { received, pending, pendingWithoutAmount: references.size };
}

export async function getAsaasSellerFinance(sellerId: number) {
  const account = await asaasSellerAccounts().findUnique({
    where: { user_id: sellerId },
  });
  if (!account?.encrypted_key) return { state: 'unconfigured' as const };
  const key = decryptKey(account.encrypted_key);
  const [balance, splits, transfers] = await Promise.all([
    asaas<{ balance: number }>('/finance/balance', key),
    readSplits(key),
    readProposalTransfers(sellerId),
  ]);
  return {
    state: 'ready' as const,
    balance: cents(balance?.balance) / 100,
    received: (splits.received + transfers.received) / 100,
    pending: (splits.pending + transfers.pending) / 100,
    pendingWithoutAmount:
      splits.pendingWithoutAmount + transfers.pendingWithoutAmount,
    updatedAt: new Date().toISOString(),
  };
}
