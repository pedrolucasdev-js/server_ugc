/**
 * Criptografa os dados bancários e as chaves Pix que ainda estão em texto aberto.
 *
 * Uso: `npm run security:encrypt-bank-data`
 * Pré-requisitos: migração 20261210120000_encrypt_user_bank_data aplicada e
 * DATA_ENCRYPTION_KEY configurada (64 caracteres hexadecimais).
 *
 * O script é idempotente: valores já criptografados são ignorados, então pode ser
 * executado mais de uma vez com segurança.
 */
import {
  ENCRYPTED_USER_FIELDS,
  encryptField,
  hasDataEncryptionKey,
  isEncrypted,
} from './lib/field-encryption.js';
import { prisma } from './lib/prisma.js';

async function main() {
  if (!hasDataEncryptionKey()) {
    throw new Error(
      'Configure DATA_ENCRYPTION_KEY (64 caracteres hexadecimais) antes de executar este script.',
    );
  }

  const select = {
    user_id: true,
    pix_key: true,
    bank_name: true,
    bank_agency: true,
    bank_account: true,
    bank_holder_name: true,
    bank_holder_document: true,
  } as const;
  let updatedUsers = 0;
  let cursor = 0;

  for (;;) {
    const users = await prisma.user.findMany({
      where: { user_id: { gt: cursor } },
      orderBy: { user_id: 'asc' },
      take: 200,
      select,
    });
    if (users.length === 0) break;

    for (const user of users) {
      const data: Record<string, string | null> = {};
      for (const field of ENCRYPTED_USER_FIELDS) {
        const value = user[field];
        if (typeof value === 'string' && value !== '' && !isEncrypted(value)) {
          data[field] = encryptField(value) ?? null;
        }
      }
      if (Object.keys(data).length > 0) {
        await prisma.user.update({ where: { user_id: user.user_id }, data });
        updatedUsers++;
      }
    }
    cursor = users[users.length - 1]?.user_id ?? cursor;
  }

  console.log(`Dados bancários criptografados em ${updatedUsers} usuário(s).`);
}

main()
  .catch((error) => {
    console.error(
      'Falha ao criptografar os dados bancários:',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
