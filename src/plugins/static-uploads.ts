import fs from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { storagePaths } from '../config/paths.js';

const INLINE_MEDIA = /\.(?:png|jpe?g|webp|gif|mp4|webm)$/i;

/**
 * Serve /uploads/images publicamente. Entregáveis em /uploads/models NUNCA são servidos
 * diretamente: só saem pela rota de download, que confere a compra.
 */
export const staticUploads = fp(
  async (fastify: FastifyInstance) => {
    fs.mkdirSync(storagePaths.images, { recursive: true });
    fs.mkdirSync(storagePaths.models, { recursive: true });

    await fastify.register(fastifyStatic, {
      root: storagePaths.uploads,
      prefix: '/uploads/',
      decorateReply: false,
      maxAge: '7d',
      immutable: true,
      allowedPath(filename) {
        const normalized = filename.replaceAll('\\', '/');
        return !/(?:^|\/)models(?:\/|$)/i.test(normalized);
      },
      setHeaders(response, filename) {
        response.header('X-Content-Type-Options', 'nosniff');
        response.header(
          'Content-Security-Policy',
          "default-src 'none'; sandbox",
        );
        const inline =
          INLINE_MEDIA.test(filename) &&
          path.dirname(filename) === storagePaths.images;
        if (!inline) response.header('Content-Disposition', 'attachment');
      },
    });
  },
  { name: 'static-uploads' },
);
