import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppError } from '../errors/app-error.js';

/**
 * Criptografia de campos sensíveis (dados bancários e chave Pix) com AES-256-GCM.
 *
 * O valor gravado no banco tem o formato `enc:v1:<base64(iv | authTag | ciphertext)>`.
 * Valores sem o prefixo são tratados como legados (texto aberto) e devolvidos como estão,
 * para que o sistema continue funcionando até a execução de `npm run security:encrypt-bank-data`.
 */
const PREFIX = 'enc:v1:';
const KEY_PATTERN = /^[a-f\d]{64}$/i;

export const ENCRYPTED_USER_FIELDS = [
  'pix_key',
  'bank_name',
  'bank_agency',
  'bank_account',
  'bank_holder_name',
  'bank_holder_document',
] as const;

export type EncryptedUserField = (typeof ENCRYPTED_USER_FIELDS)[number];

export function hasDataEncryptionKey(): boolean {
  return KEY_PATTERN.test(process.env.DATA_ENCRYPTION_KEY?.trim() ?? '');
}

function dataKey(): Buffer {
  const value = process.env.DATA_ENCRYPTION_KEY?.trim() ?? '';
  if (!KEY_PATTERN.test(value)) {
    throw new AppError(
      'A proteção de dados bancários não está configurada. Defina DATA_ENCRYPTION_KEY no servidor.',
      503,
    );
  }
  return Buffer.from(value, 'hex');
}

export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

export function encryptField(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined || value === null) return value;
  if (value === '') return null;
  if (isEncrypted(value)) return value;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', dataKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(value, 'utf8'),
    cipher.final(),
  ]);
  return (
    PREFIX +
    Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64')
  );
}

export function decryptField(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  if (!isEncrypted(value)) return value;
  const raw = Buffer.from(value.slice(PREFIX.length), 'base64');
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      dataKey(),
      raw.subarray(0, 12),
    );
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([
      decipher.update(raw.subarray(28)),
      decipher.final(),
    ]).toString('utf8');
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      'Não foi possível ler os dados bancários protegidos. Verifique DATA_ENCRYPTION_KEY.',
      500,
    );
  }
}

/** Criptografa os campos sensíveis presentes em um objeto de atualização. */
export function encryptUserFields<T extends Record<string, unknown>>(
  data: T,
): T {
  const result: Record<string, unknown> = { ...data };
  for (const field of ENCRYPTED_USER_FIELDS) {
    if (field in result)
      result[field] = encryptField(result[field] as string | null | undefined);
  }
  return result as T;
}

/** Descriptografa os campos sensíveis de um registro lido do banco. */
export function decryptUserFields<T extends object>(user: T): T {
  const result = { ...user } as Record<string, unknown>;
  for (const field of ENCRYPTED_USER_FIELDS) {
    if (field in result)
      result[field] = decryptField(result[field] as string | null | undefined);
  }
  return result as T;
}
