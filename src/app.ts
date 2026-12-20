import fastifyCors from '@fastify/cors';
import fastifyJwt from '@fastify/jwt';
import fastifyMultipart from '@fastify/multipart';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import Fastify, { FastifyInstance } from 'fastify';
import {
  allowedOrigins,
  envConfig,
  productionWarnings,
} from './config/env.config.js';
import { swaggerOptions, swaggerUiOptions } from './docs/swagger.config.js';
import { errorHandler } from './errors/app-error.js';
import { prisma } from './lib/prisma.js';
import { jsonParser } from './plugins/json-parser.js';
import { securityHeaders } from './plugins/security-headers.js';
import { staticUploads } from './plugins/static-uploads.js';
import { healthRoutes } from './routes/health.routes.js';
import { appRoutes } from './routes/index.js';
import {
  startCheckoutExpiryJob,
  stopCheckoutExpiryJob,
} from './services/checkout-expiry.service.js';

/** Campos que nunca devem aparecer nos logs. */
const REDACTED_LOG_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["asaas-access-token"]',
  'req.headers["stripe-signature"]',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.password_hash',
  'req.body.pix_key',
  'req.body.bank_holder_document',
  'req.body.bank_account',
  'req.body.stripe_secret_key',
  'password',
  'password_hash',
  'token',
  'jwt',
];

export class App {
  private static instance: App;
  private readonly fastify: FastifyInstance;
  private isInitialized = false;

  private constructor() {
    this.fastify = Fastify({
      // Corpos JSON comuns ficam limitados a 2 MB. Uploads usam multipart com limites próprios
      // (ver routes/upload.routes.ts) e não passam por este limite.
      bodyLimit: 2 * 1024 * 1024,
      trustProxy: envConfig.trustProxy,
      // Encerra conexões ociosas/lentas para não esgotar sockets (slowloris).
      requestTimeout: 15 * 60_000,
      connectionTimeout: 0,
      keepAliveTimeout: 72_000,
      ajv: { customOptions: { strict: false } },
      logger: {
        level: envConfig.logLevel,
        redact: { paths: REDACTED_LOG_PATHS, censor: '[CONFIDENCIAL]' },
      },
    });
  }

  /** Padrão Singleton: retorna a instância única da aplicação. */
  public static getInstance(): App {
    App.instance ??= new App();
    return App.instance;
  }

  /** Instância subjacente do Fastify (usada nos testes com `inject`). */
  public get server(): FastifyInstance {
    return this.fastify;
  }

  /** Registra plugins, middlewares e rotas. Idempotente. */
  public async initialize(): Promise<FastifyInstance> {
    if (this.isInitialized) return this.fastify;

    await this.registerPlugins();
    this.registerMiddlewares();
    await this.registerRoutes();

    await this.fastify.ready();
    this.isInitialized = true;
    return this.fastify;
  }

  private async registerPlugins(): Promise<void> {
    await this.fastify.register(fastifyCors, {
      origin: allowedOrigins(envConfig),
      credentials: true,
      exposedHeaders: ['Content-Disposition'],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    });

    // Limite global do multipart; cada rota de upload aplica limites menores por tipo de arquivo.
    await this.fastify.register(fastifyMultipart, {
      limits: {
        fileSize: 1024 * 1024 * 1024,
        files: 50,
        fieldSize: 10 * 1024 * 1024,
      },
    });

    await this.fastify.register(staticUploads);

    await this.fastify.register(fastifyJwt, {
      secret: envConfig.jwtSecret,
      sign: { expiresIn: envConfig.jwtExpiresIn },
    });

    if (envConfig.enableApiDocs) {
      await this.fastify.register(fastifySwagger, swaggerOptions);
      await this.fastify.register(fastifySwaggerUi, swaggerUiOptions);
    }
  }

  private registerMiddlewares(): void {
    this.fastify.register(jsonParser);
    this.fastify.register(securityHeaders, {
      hsts: envConfig.env === 'production',
    });
    this.fastify.setErrorHandler(errorHandler);

    this.fastify.get('/', async () => ({
      name: 'Marketplace API',
      status: 'ONLINE',
      documentation: envConfig.enableApiDocs ? '/docs' : undefined,
      health: '/health',
    }));

    // Caso a API seja acessada diretamente (sem o Nginx), pede aos robôs que não a rastreiem.
    this.fastify.get('/robots.txt', async (_request, reply) =>
      reply
        .type('text/plain; charset=utf-8')
        .send('User-agent: *\nDisallow: /\n'),
    );
  }

  private async registerRoutes(): Promise<void> {
    // /health para Docker/PM2 (acesso direto) e /api/health para checagem via domínio (Nginx).
    await this.fastify.register(healthRoutes, { prefix: '/health' });
    await this.fastify.register(healthRoutes, { prefix: '/api/health' });
    await this.fastify.register(appRoutes, { prefix: '/api' });
  }

  /** Inicia o servidor HTTP e as rotinas de fundo. */
  public async start(
    port = envConfig.port,
    host = envConfig.host,
  ): Promise<string> {
    await this.initialize();

    const address = await this.fastify.listen({ port, host });
    this.fastify.log.info(
      `Servidor iniciado em ${address} (NODE_ENV=${envConfig.env})`,
    );
    for (const warning of productionWarnings()) this.fastify.log.warn(warning);

    if (envConfig.enableBackgroundJobs) {
      // Devolve à loja os itens de checkouts que não foram pagos dentro do prazo.
      startCheckoutExpiryJob((message) => this.fastify.log.info(message));
    } else {
      this.fastify.log.info(
        'Rotinas de fundo desativadas nesta instância (ENABLE_BACKGROUND_JOBS=false).',
      );
    }
    if (envConfig.enableApiDocs)
      this.fastify.log.info(`Documentação Swagger em ${address}/docs`);

    return address;
  }

  /** Encerramento gracioso: para jobs, drena conexões e fecha o pool do banco. */
  public async stop(): Promise<void> {
    stopCheckoutExpiryJob();
    await this.fastify.close();
    await prisma.$disconnect();
    this.fastify.log.info('Servidor finalizado com sucesso.');
  }
}
