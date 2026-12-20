import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { storagePaths } from '../config/paths.js';
import { AppError } from '../errors/app-error.js';
import { prisma } from '../lib/prisma.js';
import { getAuthUser } from '../utils/auth.util.js';
import { resolveUploadPath } from '../services/product-attachments.js';
import {
  extensionOf,
  formatsFor,
  imageFormats,
} from '../services/ugc-policy.js';
import {
  deliverableLimit,
  deliverableBatchLimit,
  fileSize,
  mediaLimit,
  safeUploadName,
  scanUploadBatch,
  stripUnsupportedZipEntries,
  validateUpload,
} from '../services/ugc-upload-validation.js';

const uploadRoot = storagePaths.uploads;
const ownersRoot = storagePaths.owners;
const skipScanFormats = new Set(['png', 'jpg', 'jpeg']);

async function saveFiles(
  request: FastifyRequest,
  multiple: boolean,
  kind: 'images' | 'hero' | 'models' | 'video',
) {
  const deliverable = kind === 'models';
  const owner = deliverable ? getAuthUser(request) : null;
  if (deliverable && !owner) throw AppError.unauthorized();
  const query = request.query as { asset_type?: unknown };
  const category = typeof query.asset_type === 'string' ? query.asset_type : '';
  const allowed = deliverable
    ? formatsFor(category)
    : kind === 'video'
      ? ['mp4', 'webm']
      : [...imageFormats, ...(kind === 'hero' ? ['mp4', 'webm'] : [])];
  const limit = deliverable ? deliverableLimit : mediaLimit;
  const batchLimit = deliverable ? deliverableBatchLimit : 4 * mediaLimit;
  const limits = { files: multiple ? 20 : 1, fields: 0, fileSize: limit };
  const directory = deliverable ? 'models' : 'images';
  const stagingRoot = storagePaths.staging;
  await fs.promises.mkdir(stagingRoot, { recursive: true, mode: 0o700 });
  const staging = await fs.promises.mkdtemp(path.join(stagingRoot, 'batch-'));
  const staged = [];
  const published: string[] = [];
  let total = 0;

  try {
    for await (const data of request.files({ limits })) {
      const ext = extensionOf(data.filename);
      if (!safeUploadName(data.filename) || !allowed.includes(ext)) {
        data.file.resume();
        throw AppError.badRequest(
          `Nome ou formato de arquivo recusado. Formatos aceitos: ${allowed.map((value) => '.' + value).join(', ')}.`,
        );
      }

      const stored = `${deliverable ? 'ugc' : 'img'}_${crypto.randomUUID()}.${ext}`;
      const temporary = path.join(staging, stored);
      let size = 0;
      const countBytes = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          size += chunk.length;
          total += chunk.length;
          if (total > batchLimit) {
            callback(
              new AppError(
                `O lote ultrapassa o limite de ${batchLimit / (1024 * 1024)} MB.`,
                413,
              ),
            );
            return;
          }
          callback(null, chunk);
        },
      });
      await pipeline(
        data.file,
        countBytes,
        fs.createWriteStream(temporary, { flags: 'wx', mode: 0o600 }),
      );
      if (data.file.truncated)
        throw new AppError('O arquivo ultrapassa o tamanho permitido.', 413);
      // Pacotes de vendedores costumam trazer código-fonte e ZIPs de instalação:
      // esses arquivos saem do pacote em vez de recusar o envio inteiro.
      const removed =
        deliverable && ext === 'zip'
          ? await stripUnsupportedZipEntries(temporary, allowed)
          : [];
      if (removed.length) size = await fileSize(temporary);
      await validateUpload(temporary, ext, size, category);
      staged.push({
        temporary,
        stored,
        filename: data.filename,
        format: ext,
        filesize: size,
        removed,
      });
    }
    if (!staged.length)
      throw AppError.badRequest('Nenhum arquivo foi enviado.');
    // PNG e JPEG não passam pelo antivírus (deixava o envio lento); o conteúdo
    // deles já foi conferido em validateUpload.
    const toScan = staged.filter((file) => !skipScanFormats.has(file.format));
    if (toScan.length)
      await scanUploadBatch(
        toScan.map((file) => file.temporary),
        deliverable,
      );

    await fs.promises.mkdir(path.join(uploadRoot, directory), {
      recursive: true,
    });
    if (owner)
      await fs.promises.mkdir(ownersRoot, { recursive: true, mode: 0o700 });
    for (const file of staged) {
      const destination = path.join(uploadRoot, directory, file.stored);
      await fs.promises.rename(file.temporary, destination);
      published.push(destination);
      if (owner) {
        const ownership = path.join(ownersRoot, file.stored);
        await fs.promises.writeFile(ownership, String(owner.user_id), {
          flag: 'wx',
          mode: 0o600,
        });
        published.push(ownership);
      }
    }
    return staged.map((file) => ({
      url: `/uploads/${directory}/${file.stored}`,
      filename: deliverable ? file.filename : file.stored,
      filesize: file.filesize,
      ...(deliverable
        ? { stored_filename: file.stored, format: file.format }
        : {}),
      ...(file.removed.length ? { removed_files: file.removed } : {}),
    }));
  } catch (error) {
    await Promise.allSettled(
      published.map((filename) => fs.promises.unlink(filename)),
    );
    throw error;
  } finally {
    for (const filename of await fs.promises.readdir(staging)) {
      await fs.promises.unlink(path.join(staging, filename));
    }
    await fs.promises.rmdir(staging);
  }
}

function uploaded<T>(data: T) {
  return {
    success: true,
    message: 'Upload concluído.',
    data,
    timestamp: new Date().toISOString(),
  };
}

export const uploadRoutes: FastifyPluginAsync = async (fastify) => {
  const authorize = async (request: FastifyRequest) => {
    await request.jwtVerify();
  };

  fastify.get<{
    Params: { filename: string };
    Querystring: { productId?: string };
  }>('/model-preview/:filename', async (request, reply) => {
    const filename = request.params.filename;
    const url = '/uploads/models/' + filename;
    const local = resolveUploadPath(url);
    if (
      !local ||
      !/\.(?:glb|gltf|obj|fbx|zip|mtl|bin|png|jpe?g|webp|gif|tga|bmp)$/i.test(
        filename,
      )
    ) {
      throw AppError.notFound('Arquivo de prévia não encontrado.');
    }
    const user = getAuthUser(request);
    const uploader = user
      ? await fs.promises
          .readFile(path.join(ownersRoot, filename), 'utf8')
          .catch(() => '')
      : '';
    let permitted = Boolean(
      user && (uploader === String(user.user_id) || user.role === 'admin'),
    );
    const productId = Number(request.query.productId);
    if (!permitted && Number.isSafeInteger(productId) && productId > 0) {
      const product = await prisma.product.findUnique({
        where: { item_id: productId },
      });
      if (product) {
        const files: unknown =
          typeof product.model_3d_files === 'string'
            ? JSON.parse(product.model_3d_files)
            : product.model_3d_files;
        const attached =
          product.model_3d_url === url ||
          (Array.isArray(files) && files.some((file) => file?.url === url));
        permitted =
          attached &&
          ((product.status === 'published' && Number(product.price) === 0) ||
            product.creator_id === user?.user_id);
      }
    }
    if (!permitted)
      throw AppError.forbidden('A prévia interativa deste arquivo é restrita.');
    const stat = await fs.promises.stat(local).catch(() => null);
    if (!stat?.isFile())
      throw AppError.notFound('Arquivo de prévia não encontrado.');
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('Content-Length', stat.size)
      .header('X-Content-Type-Options', 'nosniff')
      .type('application/octet-stream')
      .send(fs.createReadStream(local));
  });

  // Envio anônimo é permitido apenas para a foto do cadastro, com limite por IP.
  const anonymousUploads = new Map<
    string,
    { count: number; expires: number }
  >();
  const limitAnonymousUpload = async (request: FastifyRequest) => {
    if (getAuthUser(request)) return;
    const now = Date.now();
    if (anonymousUploads.size > 10_000) {
      for (const [ip, entry] of anonymousUploads)
        if (entry.expires <= now) anonymousUploads.delete(ip);
    }
    let entry = anonymousUploads.get(request.ip);
    if (!entry || entry.expires <= now) {
      entry = { count: 0, expires: now + 10 * 60_000 };
      anonymousUploads.set(request.ip, entry);
    }
    if (++entry.count > 5) {
      throw new AppError(
        'Muitos envios de imagem sem login. Entre na sua conta ou tente mais tarde.',
        429,
      );
    }
  };

  fastify.post(
    '/image',
    { onRequest: limitAnonymousUpload },
    async (request, reply) => {
      const [file] = await saveFiles(request, false, 'images');
      return reply.code(201).send(uploaded(file));
    },
  );
  fastify.post(
    '/product-video',
    { onRequest: authorize },
    async (request, reply) => {
      const [file] = await saveFiles(request, false, 'video');
      return reply.code(201).send(uploaded(file));
    },
  );
  fastify.post(
    '/hero-media',
    { onRequest: authorize },
    async (request, reply) => {
      const [file] = await saveFiles(request, false, 'hero');
      return reply.code(201).send(uploaded(file));
    },
  );
  fastify.post('/images', { onRequest: authorize }, async (request, reply) => {
    const images = await saveFiles(request, true, 'images');
    return reply.code(201).send(uploaded({ images, total: images.length }));
  });
  fastify.post(
    '/model-3d',
    { onRequest: authorize },
    async (request, reply) => {
      const [file] = await saveFiles(request, false, 'models');
      return reply.code(201).send(uploaded(file));
    },
  );
  fastify.post(
    '/models-3d',
    { onRequest: authorize },
    async (request, reply) => {
      const files = await saveFiles(request, true, 'models');
      return reply.code(201).send(uploaded({ files, total: files.length }));
    },
  );
};
