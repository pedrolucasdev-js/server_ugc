import fs from 'node:fs/promises';
import path from 'node:path';
import { storagePaths } from '../config/paths.js';
import { AppError } from '../errors/app-error.js';
import type { ICreateProductDTO } from '../interfaces/product.interface.js';
import {
  extensionOf,
  formatsFor,
  getUgcCategory,
  imageFormats,
  ugcRequirements,
} from './ugc-policy.js';
import { inspectZip, safeUploadName } from './ugc-upload-validation.js';

export function resolveUploadPath(url: unknown) {
  if (
    typeof url !== 'string' ||
    !/^\/uploads\/(images|models)\/[\w.-]+$/.test(url)
  )
    return;
  if (!safeUploadName(path.posix.basename(url))) return;
  return path.join(storagePaths.root, url.slice(1));
}

export function productAttachmentUrls(product: Partial<ICreateProductDTO>) {
  const urls = new Set<string>();
  if (product.model_3d_url) urls.add(product.model_3d_url);
  let files: unknown = product.model_3d_files;
  if (typeof files === 'string') {
    try {
      files = JSON.parse(files);
    } catch {
      files = [];
    }
  }
  if (Array.isArray(files)) {
    for (const file of files)
      if (typeof file?.url === 'string') urls.add(file.url);
  }
  return urls;
}

export async function validateAttachmentOwnership(
  product: Partial<ICreateProductDTO>,
  userId: number,
  existing?: Partial<ICreateProductDTO>,
) {
  const existingUrls = existing
    ? productAttachmentUrls(existing)
    : new Set<string>();
  for (const url of productAttachmentUrls(product)) {
    if (existingUrls.has(url)) continue;
    if (!url.startsWith('/uploads/models/') || !resolveUploadPath(url)) {
      throw AppError.badRequest(
        'Envie o arquivo entregável pelo formulário do produto.',
      );
    }
    const owner = await fs
      .readFile(
        path.join(storagePaths.owners, path.posix.basename(url)),
        'utf8',
      )
      .catch(() => '');
    if (owner !== String(userId))
      throw AppError.forbidden(
        'Envie o arquivo entregável pela sua própria conta.',
      );
  }
}

export async function validateProductAttachments(
  product: Partial<ICreateProductDTO>,
  draft: boolean,
) {
  const category = product.asset_type ?? '';
  if (!getUgcCategory(category)) return;

  const attachments = Array.isArray(product.model_3d_files)
    ? product.model_3d_files
    : [];
  if (attachments.length > 50)
    throw AppError.badRequest('O produto pode ter até 50 anexos.');
  if (
    product.model_3d_url &&
    !attachments.some(({ url }) => url === product.model_3d_url)
  ) {
    throw AppError.badRequest(
      'Selecione como principal um arquivo da lista de anexos.',
    );
  }

  const formats: string[] = [];
  for (const attachment of attachments) {
    const { url, filename } = attachment;
    const localPath = resolveUploadPath(url);
    const ext = extensionOf(url);
    if (
      !localPath ||
      !/^\/uploads\/models\/ugc_[0-9a-f-]{36}\.[a-z0-9]+$/.test(url) ||
      !safeUploadName(filename) ||
      ext !== extensionOf(filename) ||
      !formatsFor(category).includes(ext)
    ) {
      throw AppError.badRequest(
        'Use os anexos enviados pelo formulário para esta categoria.',
      );
    }
    const stats = await fs.stat(localPath).catch(() => null);
    if (!stats?.isFile())
      throw AppError.badRequest(
        'Um dos anexos não está disponível. Envie o arquivo novamente.',
      );
    formats.push(
      ...(ext === 'zip'
        ? await inspectZip(localPath, formatsFor(category))
        : [ext]),
    );
  }

  const images = [
    product.thumbnail_url,
    product.image_front_url,
    product.image_back_url,
    product.image_left_url,
    product.image_right_url,
    ...(Array.isArray(product.preview_images) ? product.preview_images : []),
  ].filter(
    (url): url is string =>
      typeof url === 'string' &&
      url.startsWith('/uploads/images/') &&
      Boolean(resolveUploadPath(url)) &&
      imageFormats.includes(extensionOf(url)),
  );
  const imageExists = await Promise.all(
    images.map(async (url) => {
      const file = await fs.stat(resolveUploadPath(url)!).catch(() => null);
      return file?.isFile() ? url : '';
    }),
  );

  const error = ugcRequirements(
    category,
    formats.map((format) => 'file.' + format),
    imageExists.filter(Boolean),
    draft,
  );
  if (error) throw AppError.badRequest(error);
}
