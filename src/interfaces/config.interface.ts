export type LogLevel =
  'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface IAppConfig {
  env: 'development' | 'production' | 'test';
  port: number;
  host: string;
  /** true quando a API está atrás de um proxy reverso (Nginx, Cloudflare...). */
  trustProxy: boolean;
  /** Publica /docs (sempre em dev; em produção só com ENABLE_API_DOCS=true). */
  enableApiDocs: boolean;
  /** Executa rotinas periódicas (expiração de checkout). Desligue em réplicas extras. */
  enableBackgroundJobs: boolean;
  logLevel: LogLevel;
  jwtSecret: string;
  jwtExpiresIn: string;
  /** Origens extras do CORS, separadas por vírgula. */
  corsOrigin: string;
  clientUrl: string;
  stripeSecretKey: string;
  stripePublishableKey: string;
  stripeWebhookSecret: string;
}
