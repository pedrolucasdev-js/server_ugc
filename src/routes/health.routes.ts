import type { FastifyPluginAsync } from 'fastify';
import { prisma } from '../lib/prisma.js';

/**
 * Health checks para Docker, Nginx, PM2 e monitoramento externo.
 *  - GET /health        (liveness)  o processo está de pé
 *  - GET /health/ready  (readiness) o banco responde
 */
export const healthRoutes: FastifyPluginAsync = async (fastify) => {
  const noStore = { 'Cache-Control': 'no-store' };

  fastify.get('/', { logLevel: 'warn' }, async (_request, reply) => {
    reply.headers(noStore);
    return { status: 'ok', uptime: Math.round(process.uptime()) };
  });

  fastify.get('/ready', { logLevel: 'warn' }, async (request, reply) => {
    reply.headers(noStore);
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'up' };
    } catch (error) {
      request.log.error(
        { err: error },
        'Health check: banco de dados indisponível',
      );
      return reply.status(503).send({ status: 'error', database: 'down' });
    }
  });
};
