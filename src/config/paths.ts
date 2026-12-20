import path from 'node:path';

/**
 * Pastas de armazenamento local de arquivos.
 *
 * Por padrão ficam no diretório de trabalho da API (comportamento original). Em produção defina
 * STORAGE_DIR para um volume persistente (ex.: /data no Docker) e faça backup dele junto do banco.
 *
 *  - uploads/          arquivos públicos (images) e entregáveis protegidos (models)
 *  - .upload-owners/   dono de cada entregável enviado (controle de acesso)
 *  - .upload-staging/  área temporária durante validação/antivírus
 */
const storageRoot = path.resolve(
  process.env.STORAGE_DIR?.trim() || process.cwd(),
);

export const storagePaths = {
  root: storageRoot,
  uploads: path.join(storageRoot, 'uploads'),
  images: path.join(storageRoot, 'uploads', 'images'),
  models: path.join(storageRoot, 'uploads', 'models'),
  owners: path.join(storageRoot, '.upload-owners'),
  staging: path.join(storageRoot, '.upload-staging'),
} as const;
