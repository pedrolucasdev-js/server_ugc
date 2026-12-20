import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';

interface SecurityHeadersOptions {
  hsts: boolean;
}

/**
 * Cabeçalhos HTTP de segurança aplicados a todas as respostas da API.
 * (O Nginx também pode aplicá-los; repetir aqui protege quando a API é acessada diretamente.)
 */
export const securityHeaders = fp<SecurityHeadersOptions>(
  async (fastify: FastifyInstance, options) => {
    fastify.addHook('onRequest', async (_request, reply) => {
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('X-Frame-Options', 'SAMEORIGIN');
      reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
      reply.header(
        'Permissions-Policy',
        'camera=(), microphone=(), geolocation=()',
      );
      reply.header('Cross-Origin-Opener-Policy', 'same-origin');
      // A API não tem páginas para buscadores.
      reply.header('X-Robots-Tag', 'noindex, nofollow');
      if (options.hsts) {
        reply.header(
          'Strict-Transport-Security',
          'max-age=31536000; includeSubDomains',
        );
      }
    });
  },
  { name: 'security-headers' },
);
