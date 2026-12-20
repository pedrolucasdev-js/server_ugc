import { prisma } from '../lib/prisma.js';
import type { AsaasSellerAccount } from '@prisma/client';

type AccountId = { user_id: number };
type AccountCredentials = Pick<
  AsaasSellerAccount,
  'account_id' | 'wallet_id' | 'encrypted_key' | 'provisioned_at'
>;

interface SellerAccounts {
  findUnique(args: { where: AccountId }): Promise<AsaasSellerAccount | null>;
  create(args: { data: AccountId }): Promise<AsaasSellerAccount>;
  delete(args: { where: AccountId }): Promise<AsaasSellerAccount>;
  update(args: {
    where: AccountId;
    data: AccountCredentials;
  }): Promise<AsaasSellerAccount>;
}

export function asaasSellerAccounts(
  client: Pick<
    typeof prisma,
    'asaasSellerAccount' | 'asaasSandboxSellerAccount'
  > = prisma,
): SellerAccounts {
  return process.env.ASAAS_ENV === 'sandbox'
    ? client.asaasSandboxSellerAccount
    : client.asaasSellerAccount;
}
