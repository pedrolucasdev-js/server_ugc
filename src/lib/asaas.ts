import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppError } from '../errors/app-error.js';

export class AsaasError extends AppError {
  constructor(
    readonly providerStatus: number,
    message: string,
  ) {
    super(
      message,
      providerStatus === 400 || providerStatus === 422 ? 400 : 502,
    );
  }
}

export function getAsaasApiKey() {
  const sandbox = process.env.ASAAS_ENV === 'sandbox';
  const variable = sandbox ? 'ASAAS_SANDBOX_API_KEY' : 'ASAAS_API_KEY';
  const key = process.env[variable]?.trim();
  if (key && isAsaasKeyFromOtherEnvironment(key, sandbox)) {
    const expected = sandbox ? 'Sandbox' : 'produção';
    throw new AppError(
      `A chave principal do Asaas em ${variable} precisa ser do ambiente de ${expected}.`,
      503,
    );
  }
  return key;
}

function isAsaasKeyFromOtherEnvironment(key: string, sandbox: boolean) {
  return key.startsWith(sandbox ? '$aact_prod_' : '$aact_hmlg_');
}

export async function asaas<T>(
  path: string,
  key: string,
  body?: object,
): Promise<T> {
  const sandbox = process.env.ASAAS_ENV === 'sandbox';
  if (isAsaasKeyFromOtherEnvironment(key, sandbox)) {
    throw AppError.conflict(
      'A credencial da conta do vendedor no Asaas pertence a outro ambiente.',
    );
  }
  const base = sandbox
    ? 'https://api-sandbox.asaas.com/v3'
    : 'https://api.asaas.com/v3';
  const multipart = body instanceof FormData;
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      access_token: key,
      'User-Agent': 'StoreMarketplace/1.0',
      Accept: 'application/json',
      ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? (multipart ? body : JSON.stringify(body)) : undefined,
    signal: AbortSignal.timeout(20_000),
    redirect: 'error',
  }).catch(() => {
    throw new AppError(
      'Não foi possível confirmar a operação com o Asaas.',
      502,
    );
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const description = data?.errors?.[0]?.description;
    const message =
      response.status === 400 || response.status === 422
        ? typeof description === 'string' && !description.includes(key)
          ? description.slice(0, 300)
          : 'O Asaas recusou os dados enviados.'
        : 'O Asaas não autorizou a operação ou está indisponível. Verifique a configuração da conta principal.';
    throw new AsaasError(response.status, message);
  }
  return data as T;
}

export function encryptionKey() {
  const value = process.env.ASAAS_SUBACCOUNT_ENCRYPTION_KEY ?? '';
  if (!/^[a-f\d]{64}$/i.test(value))
    throw new AppError(
      'O cadastro Asaas precisa ser configurado pela plataforma.',
      503,
    );
  return Buffer.from(value, 'hex');
}

export function encryptKey(value: string, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(value, 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
    'base64',
  );
}

export function decryptKey(value: string) {
  const encrypted = Buffer.from(value, 'base64');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    encryptionKey(),
    encrypted.subarray(0, 12),
  );
  decipher.setAuthTag(encrypted.subarray(12, 28));
  return Buffer.concat([
    decipher.update(encrypted.subarray(28)),
    decipher.final(),
  ]).toString('utf8');
}
