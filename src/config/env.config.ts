import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { IAppConfig } from '../interfaces/config.interface.js';

/**
 * Configuração central da API.
 *
 * Todas as variáveis de ambiente "de infraestrutura" são lidas e validadas aqui, uma única vez,
 * na inicialização. Em produção a API se recusa a subir com configuração insegura ou incompleta
 * (fail-fast), em vez de falhar no meio de uma requisição.
 *
 * Variáveis de integrações (Asaas, ClamAV...) continuam sendo lidas sob demanda nos próprios
 * módulos, pois podem ser trocadas em testes; aqui só verificamos a presença delas em produção.
 */

const KNOWN_INSECURE_SECRETS = new Set([
  'marketplace-super-secret-jwt-key-2026-production-ready',
]);

const boolean = (fallback: boolean) =>
  z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((value) =>
      value ? ['1', 'true', 'yes', 'on'].includes(value) : fallback,
    );

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || '');

const schema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  TRUST_PROXY: boolean(false),
  ENABLE_API_DOCS: boolean(false),
  // Com várias instâncias da API, deixe true em apenas uma delas.
  ENABLE_BACKGROUND_JOBS: boolean(true),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .optional(),
  DATABASE_URL: optionalString,
  JWT_SECRET: optionalString,
  JWT_EXPIRES_IN: z.string().trim().min(1).default('1d'),
  DATA_ENCRYPTION_KEY: optionalString,
  CLIENT_URL: z.string().trim().min(1).default('http://localhost:3000'),
  CORS_ORIGIN: optionalString,
  STRIPE_SECRET_KEY: optionalString,
  STRIPE_PUBLISHABLE_KEY: optionalString,
  STRIPE_WEBHOOK_SECRET: optionalString,
});

function loadConfig(source: NodeJS.ProcessEnv = process.env): IAppConfig {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(
      `Variáveis de ambiente inválidas:\n - ${issues.join('\n - ')}`,
    );
  }
  const env = parsed.data;
  const production = env.NODE_ENV === 'production';
  const jwtSecret = KNOWN_INSECURE_SECRETS.has(env.JWT_SECRET)
    ? ''
    : env.JWT_SECRET;

  if (production) {
    const problems: string[] = [];
    if (Buffer.byteLength(jwtSecret) < 32)
      problems.push('JWT_SECRET precisa de pelo menos 32 bytes.');
    if (!/^[a-f\d]{64}$/i.test(env.DATA_ENCRYPTION_KEY)) {
      problems.push(
        'DATA_ENCRYPTION_KEY precisa de 64 caracteres hexadecimais (npm run security:generate-key).',
      );
    }
    if (!env.DATABASE_URL) problems.push('DATABASE_URL não foi definida.');
    if (problems.length) {
      throw new Error(
        `Configuração de produção inválida:\n - ${problems.join('\n - ')}`,
      );
    }
  }

  return {
    env: env.NODE_ENV,
    port: env.PORT,
    host: env.HOST,
    trustProxy: env.TRUST_PROXY,
    enableApiDocs: !production || env.ENABLE_API_DOCS,
    enableBackgroundJobs: env.ENABLE_BACKGROUND_JOBS && env.NODE_ENV !== 'test',
    logLevel: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
    // Em desenvolvimento um segredo aleatório por processo evita depender de um valor fixo no código.
    jwtSecret: jwtSecret || randomBytes(32).toString('hex'),
    jwtExpiresIn: env.JWT_EXPIRES_IN,
    corsOrigin: env.CORS_ORIGIN,
    clientUrl: env.CLIENT_URL,
    stripeSecretKey: env.STRIPE_SECRET_KEY,
    stripePublishableKey: env.STRIPE_PUBLISHABLE_KEY,
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
  };
}

/** Avisos de integrações opcionais que, em produção, normalmente deveriam estar configuradas. */
export function productionWarnings(
  source: NodeJS.ProcessEnv = process.env,
): string[] {
  if (source.NODE_ENV !== 'production') return [];
  const warnings: string[] = [];
  if (!/^https:\/\//i.test(source.CLIENT_URL ?? ''))
    warnings.push('CLIENT_URL não usa https://: configure o certificado TLS.');
  if (source.ASAAS_ENV === 'sandbox')
    warnings.push(
      'ASAAS_ENV=sandbox em produção: pagamentos reais estão desativados.',
    );
  if (!source.ASAAS_WEBHOOK_TOKEN)
    warnings.push(
      'ASAAS_WEBHOOK_TOKEN vazio: webhooks do Asaas serão rejeitados.',
    );
  if (!/^[a-f\d]{64}$/i.test(source.ASAAS_SUBACCOUNT_ENCRYPTION_KEY ?? '')) {
    warnings.push('ASAAS_SUBACCOUNT_ENCRYPTION_KEY ausente ou inválida.');
  }
  if (!source.UGC_CLAMSCAN_PATH)
    warnings.push('UGC_CLAMSCAN_PATH vazio: uploads não passam por antivírus.');
  if (/^(1|true|yes|on)$/i.test(source.UGC_ANTIVIRUS_OPTIONAL ?? '')) {
    warnings.push(
      'UGC_ANTIVIRUS_OPTIONAL ativo: arquivos 3D são aceitos sem antivírus (use só em demonstração).',
    );
  }
  if (!source.TRUST_PROXY || source.TRUST_PROXY === 'false') {
    warnings.push(
      'TRUST_PROXY=false: atrás do Nginx, o IP real do cliente (rate limit) não será identificado.',
    );
  }
  return warnings;
}

/** Lista de origens aceitas pelo CORS, normalizadas. */
export function allowedOrigins(config: IAppConfig): string[] {
  const origins = [config.clientUrl, ...config.corsOrigin.split(',')].flatMap(
    (value) => {
      const url = URL.parse(value.trim());
      return url && ['http:', 'https:'].includes(url.protocol)
        ? [url.origin]
        : [];
    },
  );
  if (config.env === 'development')
    origins.push('http://localhost:3000', 'http://127.0.0.1:3000');
  return [...new Set(origins)];
}

export const envConfig: IAppConfig = loadConfig();
