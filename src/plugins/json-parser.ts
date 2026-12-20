import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';

/** Rotas de webhook que precisam do corpo bruto (string) para validar assinatura. */
const RAW_BODY_ROUTES = ['/stripe/webhook'];

/**
 * Parser JSON tolerante:
 *  - aceita `Content-Type: application/json` com corpo vazio (vira `{}`),
 *  - entrega o corpo bruto às rotas de webhook que verificam assinatura,
 *  - responde 400 para JSON malformado.
 */
export const jsonParser = fp(
  async (fastify: FastifyInstance) => {
    fastify.addContentTypeParser(
      'application/json',
      { parseAs: 'string' },
      (request, body: string, done) => {
        const pathname = request.url.split('?')[0] ?? '';
        if (RAW_BODY_ROUTES.some((route) => pathname.endsWith(route))) {
          done(null, body);
          return;
        }
        if (!body || body.trim() === '') {
          done(null, {});
          return;
        }
        try {
          done(null, JSON.parse(body));
        } catch (err) {
          const error = err as Error & { statusCode?: number };
          error.statusCode = 400;
          done(error, undefined);
        }
      },
    );
  },
  { name: 'json-parser' },
);
