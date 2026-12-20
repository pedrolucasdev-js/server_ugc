import { prisma } from '../lib/prisma.js';
import { destinationHash, parsePixKey } from './seller-withdrawal.service.js';

/**
 * Webhook de validação de saque do Asaas ("Mecanismos de segurança").
 *
 * Com o IP do servidor na whitelist da conta principal e o evento crítico desligado para ele,
 * as transferências pedidas pela API deixam de exigir o código por SMS/app. Em troca, o Asaas
 * pergunta a esta API, antes de cada operação, se ela deve acontecer. Só aprovamos o que a
 * própria plataforma registrou: saques de vendedores, repasses de propostas do chat e splits
 * de vendas. Qualquer outra coisa é recusada.
 */

export type ValidationDecision =
  { status: 'APPROVED' } | { status: 'REFUSED'; refuseReason: string };

type TransferPayload = {
  id?: string;
  value?: number;
  status?: string;
  type?: string;
  walletId?: string | null;
  externalReference?: string | null;
  bankAccount?: { pixAddressKey?: string | null } | null;
};

type SplitPayload = {
  id?: string;
  walletId?: string | null;
  payment?: { externalReference?: string | null } | null;
};

type PixRefundPayload = {
  externalReference?: string | null;
  payment?: { externalReference?: string | null } | null;
};

export type ValidationEvent = {
  type?: string;
  transfer?: TransferPayload;
  paymentSplit?: SplitPayload;
  pixRefund?: PixRefundPayload;
};

const approve = (): ValidationDecision => ({ status: 'APPROVED' });
const refuse = (refuseReason: string): ValidationDecision => ({
  status: 'REFUSED',
  refuseReason,
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function environment() {
  return process.env.ASAAS_ENV === 'sandbox' ? 'sandbox' : 'production';
}

/**
 * O saque é gravado antes da chamada ao Asaas e o id da transferência logo depois da resposta.
 * Como o Asaas consulta este webhook alguns segundos depois, em geral o id já está salvo;
 * mesmo assim, esperamos um pouco antes de recusar.
 */
async function findWithdrawal(
  transfer: TransferPayload,
  attempts: number,
  delayMs: number,
) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const found = await prisma.sellerWithdrawal.findFirst({
      where: {
        environment: environment(),
        OR: [
          ...(transfer.id ? [{ asaas_transfer_id: transfer.id }] : []),
          ...(transfer.externalReference?.startsWith('wd_')
            ? [{ external_reference: transfer.externalReference }]
            : []),
        ],
      },
    });
    if (found) return found;
    if (attempt < attempts - 1) await sleep(delayMs);
  }
  return null;
}

async function validateTransfer(
  transfer: TransferPayload | undefined,
  wait: { attempts: number; delayMs: number },
) {
  if (
    !transfer?.id ||
    typeof transfer.value !== 'number' ||
    !Number.isFinite(transfer.value)
  ) {
    return refuse('Transferência sem dados suficientes para conferência.');
  }
  const valueCents = Math.round(transfer.value * 100);

  // Repasse do sinal de proposta (conta principal → subconta do vendedor).
  if (transfer.externalReference?.startsWith('chat-release-')) {
    const proposal = await prisma.customOrder.findFirst({
      where: {
        asaas_transfer_reference: transfer.externalReference,
        status: 'release_pending',
      },
      select: { custom_order_id: true },
    });
    return proposal
      ? approve()
      : refuse('Repasse de proposta não registrado na plataforma.');
  }

  if (transfer.walletId && !transfer.externalReference) {
    // Alguns payloads não trazem a referência: aceita só transferência para a carteira de um
    // vendedor que tenha um repasse de proposta aguardando confirmação.
    const account =
      (await prisma.asaasSellerAccount.findFirst({
        where: { wallet_id: transfer.walletId },
      })) ??
      (await prisma.asaasSandboxSellerAccount.findFirst({
        where: { wallet_id: transfer.walletId },
      }));
    if (account) {
      const pending = await prisma.customOrder.findFirst({
        where: {
          seller_id: account.user_id,
          status: 'release_pending',
          asaas_transfer_reference: { not: null },
        },
        select: { custom_order_id: true },
      });
      if (pending) return approve();
    }
  }

  // Saque do vendedor (subconta → chave Pix).
  const withdrawal = await findWithdrawal(
    transfer,
    wait.attempts,
    wait.delayMs,
  );
  if (!withdrawal) return refuse('Transferência não encontrada na plataforma.');
  if (!['requested', 'processing'].includes(withdrawal.status)) {
    return refuse('O saque não está mais aguardando envio.');
  }
  if (withdrawal.value_cents !== valueCents)
    return refuse('O valor não confere com o saque solicitado.');
  if (
    withdrawal.asaas_transfer_id &&
    withdrawal.asaas_transfer_id !== transfer.id
  ) {
    return refuse('A transferência não corresponde ao saque registrado.');
  }

  const informedKey = parsePixKey(transfer.bankAccount?.pixAddressKey ?? null);
  if (
    withdrawal.destination_hash &&
    informedKey &&
    destinationHash(informedKey.key) !== withdrawal.destination_hash
  ) {
    return refuse('A chave Pix de destino não confere com a do saque.');
  }
  return approve();
}

async function validateSplit(split: SplitPayload | undefined) {
  if (!split?.walletId) return refuse('Split sem carteira de destino.');
  const known =
    (await prisma.asaasSellerAccount.findFirst({
      where: { wallet_id: split.walletId },
    })) ??
    (await prisma.asaasSandboxSellerAccount.findFirst({
      where: { wallet_id: split.walletId },
    }));
  if (!known)
    return refuse(
      'Carteira de destino não pertence a um vendedor da plataforma.',
    );
  return approve();
}

/** Estorno Pix pedido pelo cliente em Meus Pedidos (só se a opção de estornos estiver ligada no Asaas). */
async function validatePixRefund(refund: PixRefundPayload | undefined) {
  const reference =
    refund?.payment?.externalReference ?? refund?.externalReference;
  if (!reference) return refuse('Estorno sem referência do pedido.');
  const order = await prisma.order.findFirst({
    where: { transaction_code: reference, status: 'refund_pending' },
    select: { order_id: true },
  });
  return order ? approve() : refuse('Estorno não solicitado pela plataforma.');
}

export async function validateAsaasOperation(
  event: ValidationEvent | null,
  wait = { attempts: 5, delayMs: 700 },
): Promise<ValidationDecision> {
  switch (event?.type) {
    case 'TRANSFER':
      return validateTransfer(event.transfer, wait);
    case 'PAYMENT_SPLIT':
      return validateSplit(event.paymentSplit);
    case 'PIX_REFUND':
      return validatePixRefund(event.pixRefund);
    default:
      // QR Code Pix, boletos e recargas não são feitos pela plataforma.
      return refuse('Operação não permitida pela plataforma.');
  }
}
