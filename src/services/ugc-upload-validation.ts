import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { open, rename, stat, unlink } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { ZipArchive } from 'archiver';
import { openPromise } from 'yauzl';
import { AppError } from '../errors/app-error.js';
import { extensionOf, formatsFor } from './ugc-policy.js';

const mebibyte = 1024 * 1024;
export const mediaLimit = 20 * mebibyte;
export const deliverableLimit = 200 * mebibyte;
export const deliverableBatchLimit = 2 * deliverableLimit;
const zipEntryLimit = 1000;
const zipExpandedLimit = 400 * mebibyte;
let activeScans = 0;
const scan = promisify(execFile);
const textLimit = 8 * 1024 * 1024;
const textFormats = new Set([
  'lua',
  'luau',
  'txt',
  'md',
  'obj',
  'mtl',
  'gltf',
  'rbxmx',
  'rbxlx',
  'dae',
]);
const executable =
  /^(?:MZ|\x7fELF|#!)|^\s*<(?:!doctype\s+html|html\b|svg\b|script\b)/i;

export function safeUploadName(name: string) {
  return (
    name.length > 0 &&
    name.length <= 240 &&
    // eslint-disable-next-line no-control-regex -- bloquear caracteres de controle é o objetivo da regra
    !/[\x00-\x1f\x7f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]|[ .]$/.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) &&
    !/\.(?:exe|dll|msi|bat|cmd|ps1|vbs|js|jar|scr|lnk|sh|html|hta|svg)\./i.test(
      name,
    ) &&
    name !== '..'
  );
}

function sampleSizeFor(ext: string, size: number) {
  if (textFormats.has(ext)) return Math.min(size, textLimit);
  return Math.min(size, ext === 'glb' ? textLimit + 20 : 4096);
}

function validateGltfJson(json: string) {
  const asset = JSON.parse(json.replace(/^\uFEFF/, ''));
  const resources = [...(asset.buffers ?? []), ...(asset.images ?? [])];
  return (
    /^2\./.test(asset.asset?.version) &&
    resources.every(
      ({ uri }) =>
        uri === undefined ||
        (typeof uri === 'string' && isLocalGltfResource(uri)),
    )
  );
}

function isLocalGltfResource(uri: string) {
  if (
    /^data:(?:application\/(?:octet-stream|gltf-buffer)|image\/(?:png|jpeg|webp));base64,[a-z0-9+/=]+$/i.test(
      uri,
    )
  ) {
    return true;
  }
  try {
    const parts = uri.replace(/^\.\//, '').split('/').map(decodeURIComponent);
    return (
      parts.every(
        (part) => safeUploadName(part) && /^[\p{L}\p{N}_. -]+$/u.test(part),
      ) && /\.(?:bin|png|jpe?g|webp)$/i.test(parts.at(-1) ?? '')
    );
  } catch {
    return false;
  }
}

function verifyContent(ext: string, bytes: Buffer, size: number) {
  const header = bytes.toString('latin1').replace(/^\xef\xbb\xbf/, '');
  const hex = bytes.toString('hex');
  const at = (offset: number, value: string) =>
    header.startsWith(value, offset);
  const match = (pattern: RegExp) => pattern.test(header);
  if (
    !size ||
    executable.test(header) ||
    (/^(?:feedface|feedfacf|cefaedfe|cffaedfe|cafebabe|504b)/.test(hex) &&
      ext !== 'zip')
  ) {
    throw AppError.badRequest(
      'Arquivo vazio ou conteúdo incompatível com o formato.',
    );
  }

  const signatures: Record<string, () => boolean> = {
    png: () => hex.startsWith('89504e470d0a1a0a') && at(12, 'IHDR'),
    jpg: () => hex.startsWith('ffd8ff'),
    jpeg: () => hex.startsWith('ffd8ff'),
    gif: () => match(/^GIF8[79]a/),
    webp: () => at(0, 'RIFF') && at(8, 'WEBP'),
    mp4: () => at(4, 'ftyp'),
    webm: () => hex.startsWith('1a45dfa3') && header.includes('webm'),
    pdf: () => at(0, '%PDF-'),
    psd: () => hex.startsWith('384250530001'),
    bmp: () => at(0, 'BM'),
    dds: () => at(0, 'DDS '),
    hdr: () => match(/^#\?(?:RADIANCE|RGBE)/),
    exr: () => hex.startsWith('762f3101'),
    tga: () =>
      bytes.length >= 18 &&
      [1, 2, 3, 9, 10, 11].includes(bytes[2]!) &&
      bytes.readUInt16LE(12) > 0 &&
      bytes.readUInt16LE(14) > 0 &&
      [8, 15, 16, 24, 32].includes(bytes[16]!),
    glb: () => {
      if (
        bytes.length < 20 ||
        !at(0, 'glTF') ||
        bytes.readUInt32LE(4) !== 2 ||
        bytes.readUInt32LE(8) !== size ||
        !at(16, 'JSON')
      )
        return false;
      const jsonEnd = 20 + bytes.readUInt32LE(12);
      return (
        jsonEnd <= bytes.length &&
        validateGltfJson(bytes.toString('utf8', 20, jsonEnd))
      );
    },
    gltf: () => validateGltfJson(bytes.toString('utf8')),
    rbxm: () => hex.startsWith('3c726f626c6f782189ff0d0a1a0a'),
    rbxl: () => hex.startsWith('3c726f626c6f782189ff0d0a1a0a'),
    rbx: () => hex.startsWith('3c726f626c6f782189ff0d0a1a0a'),
    rbxmx: () => match(/^\s*(?:<\?xml[^>]*\?>\s*)?<roblox[\s>]/),
    rbxlx: () => match(/^\s*(?:<\?xml[^>]*\?>\s*)?<roblox[\s>]/),
    dae: () => match(/^\s*(?:<\?xml[^>]*\?>\s*)?<COLLADA[\s>]/),
    fbx: () => at(0, 'Kaydara FBX Binary  \0') || match(/^;\s*FBX/i),
    blend: () =>
      at(0, 'BLENDER') ||
      hex.startsWith('28b52ffd') ||
      hex.startsWith('1f8b08'),
    ply: () =>
      match(
        /^ply\r?\nformat (?:ascii|binary_little_endian|binary_big_endian) /,
      ),
    stl: () =>
      (bytes.length >= 84 && 84 + bytes.readUInt32LE(80) * 50 === size) ||
      match(/^solid\b/),
    '3ds': () =>
      bytes.length >= 6 &&
      hex.startsWith('4d4d') &&
      bytes.readUInt32LE(2) === size,
    zip: () => hex.startsWith('504b0304'),
  };

  try {
    if (textFormats.has(ext)) {
      const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      // eslint-disable-next-line no-control-regex -- texto com bytes de controle é tratado como binário
      if (size > textLimit || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value))
        throw new Error();
      if (
        ['rbxmx', 'rbxlx', 'dae'].includes(ext) &&
        /<!\s*(?:DOCTYPE|ENTITY)\b|<\?xml-stylesheet\b/i.test(value)
      )
        throw new Error();
      if (
        ['lua', 'luau', 'rbxmx', 'rbxlx'].includes(ext) &&
        /\b(?:loadstring\s*\(|require\s*\(\s*\d+)/i.test(value)
      )
        throw new Error();
    }
    if (Object.hasOwn(signatures, ext) && !signatures[ext]!())
      throw new Error();
  } catch {
    throw AppError.badRequest(`Conteúdo inválido ou bloqueado para .${ext}.`);
  }
}

export async function inspectZip(filename: string, allowed: string[]) {
  const formats = new Set<string>();
  const names = new Set<string>();
  // Motivo legível para o vendedor quando um arquivo específico é recusado.
  let rejected = '';
  try {
    const archive = await openPromise(filename, { strictFileNames: true });
    try {
      if (archive.entryCount > zipEntryLimit) {
        throw new AppError(
          `O ZIP aceita até ${zipEntryLimit} entradas, incluindo pastas.`,
          413,
        );
      }
      let total = 0;
      for await (const entry of archive.eachEntry()) {
        const name = entry.fileName.replace(/\/$/, '');
        const isDirectory = entry.fileName.endsWith('/');
        const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
        if (
          name
            .split('/')
            .some((part) => !safeUploadName(part) || part === '.') ||
          entry.isEncrypted() ||
          names.has(name.toLowerCase()) ||
          (mode !== 0 && mode !== (isDirectory ? 0x4000 : 0x8000))
        )
          throw new Error();
        const localHeader = await archive.readLocalFileHeaderPromise(entry);
        if (
          !localHeader.fileName.equals(entry.fileNameRaw) ||
          localHeader.generalPurposeBitFlag !== entry.generalPurposeBitFlag ||
          localHeader.compressionMethod !== entry.compressionMethod
        )
          throw new Error();
        names.add(name.toLowerCase());
        if (isDirectory) {
          if (entry.uncompressedSize !== 0) throw new Error();
          continue;
        }

        const ext = extensionOf(name);
        const size = entry.uncompressedSize;
        total += size;
        if (total > zipExpandedLimit) {
          throw new AppError(
            `O ZIP ultrapassa ${zipExpandedLimit / mebibyte} MB descompactados.`,
            413,
          );
        }
        if (size > deliverableLimit) {
          throw new AppError(
            `Cada arquivo dentro do ZIP pode ter até ${deliverableLimit / mebibyte} MB.`,
            413,
          );
        }
        if (ext === 'zip') {
          rejected = `${name} é um ZIP dentro do ZIP. Extraia o conteúdo ou envie-o separado.`;
          throw new Error();
        }
        if (!allowed.includes(ext)) {
          rejected = `${name} tem um formato não aceito (${ext ? '.' + ext : 'sem extensão'}). Remova-o do pacote.`;
          throw new Error();
        }
        if (
          size > Math.max(1024 * 1024, entry.compressedSize * 200) ||
          (textFormats.has(ext) && size > textLimit)
        )
          throw new Error();
        const stream = await archive.openReadStreamPromise(entry);
        const sampleSize = sampleSizeFor(ext, size);
        const sample = Buffer.alloc(sampleSize);
        let offset = 0;
        for await (const chunk of stream) {
          offset += chunk.copy(
            sample,
            offset,
            0,
            Math.min(sampleSize - offset, chunk.length),
          );
        }
        try {
          verifyContent(ext, sample, size);
        } catch (error) {
          rejected = `${name}: o conteúdo não corresponde a .${ext}.`;
          throw error;
        }
        formats.add(ext);
      }
    } finally {
      archive.close();
    }
    if (!formats.size) throw new Error();
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 413) throw error;
    if (rejected)
      throw AppError.badRequest(`ZIP inválido ou bloqueado: ${rejected}`);
    throw AppError.badRequest(
      'ZIP inválido ou bloqueado. Confira os formatos permitidos e mantenha o pacote sem ZIPs aninhados.',
    );
  }
  return [...formats];
}

/**
 * Retira do ZIP os arquivos cujo formato a categoria não aceita (código, ZIPs
 * internos, backups .blend1...) e regrava o pacote sem eles. Devolve os caminhos
 * removidos. Não decide se o pacote é seguro: nomes perigosos, entradas
 * criptografadas, links e conteúdo falso continuam para inspectZip recusar.
 */
export async function stripUnsupportedZipEntries(
  filename: string,
  allowed: string[],
) {
  const removed: string[] = [];
  let archive;
  try {
    archive = await openPromise(filename, {
      strictFileNames: true,
      lazyEntries: true,
    });
  } catch {
    return removed; // inspectZip devolve o erro adequado.
  }
  try {
    if (archive.entryCount > zipEntryLimit) return removed;
    let declared = 0;
    for await (const entry of archive.eachEntry()) {
      if (entry.isEncrypted()) return [];
      declared += entry.uncompressedSize;
      if (declared > zipExpandedLimit) return [];
      if (entry.fileName.endsWith('/')) continue;
      const ext = extensionOf(entry.fileName);
      if (ext === 'zip' || !allowed.includes(ext)) removed.push(entry.fileName);
    }
  } catch {
    return [];
  } finally {
    archive.close();
  }
  if (!removed.length) return removed;

  const skip = new Set(removed);
  const cleaned = filename + '.limpo';
  const output = new ZipArchive({ zlib: { level: 6 } });
  const written = pipeline(
    output,
    createWriteStream(cleaned, { flags: 'wx', mode: 0o600 }),
  );
  try {
    const source = await openPromise(filename, { strictFileNames: true });
    try {
      let kept = 0;
      for await (const entry of source.eachEntry()) {
        if (entry.fileName.endsWith('/') || skip.has(entry.fileName)) continue;
        const stream = await source.openReadStreamPromise(entry);
        const chunks: Buffer[] = [];
        for await (const chunk of stream) chunks.push(chunk as Buffer);
        const added = once(output, 'entry');
        output.append(Buffer.concat(chunks), {
          name: entry.fileName,
          date: entry.getLastModDate(),
        });
        await added; // um arquivo por vez na memória
        kept++;
      }
      if (!kept)
        throw AppError.badRequest(
          'O ZIP não tem nenhum arquivo em formato aceito. Formatos aceitos: ' +
            allowed.map((value) => '.' + value).join(', ') +
            '.',
        );
    } finally {
      source.close();
    }
    await output.finalize();
    await written;
    await rename(cleaned, filename);
  } catch (error) {
    output.abort();
    await written.catch(() => undefined);
    await unlink(cleaned).catch(() => undefined);
    if (error instanceof AppError) throw error;
    return [];
  }
  return removed;
}

export async function fileSize(filename: string) {
  return (await stat(filename)).size;
}

export async function validateUpload(
  filename: string,
  ext: string,
  size: number,
  category: string,
) {
  const file = await open(filename, 'r');
  try {
    if (textFormats.has(ext) && size > textLimit)
      throw AppError.badRequest('Arquivos de texto devem ter até 8 MB.');
    const sample = Buffer.alloc(sampleSizeFor(ext, size));
    const { bytesRead } = await file.read(sample, 0, sample.length, 0);
    verifyContent(ext, sample.subarray(0, bytesRead), size);
  } finally {
    await file.close();
  }
  if (ext === 'zip') await inspectZip(filename, formatsFor(category));
}

export async function scanUploadBatch(
  filenames: string[],
  scanRequired: boolean,
) {
  const scanner = process.env.UGC_CLAMSCAN_PATH;
  // UGC_ANTIVIRUS_OPTIONAL=true: só para ambientes de demonstração sem ClamAV (ex.: Render grátis).
  const optional = /^(1|true|yes|on)$/i.test(
    process.env.UGC_ANTIVIRUS_OPTIONAL ?? '',
  );
  if (!scanner && (!scanRequired || optional)) return;
  if (!scanner)
    throw new AppError(
      'A verificação antivírus está indisponível. Tente novamente mais tarde.',
      503,
    );
  if (activeScans >= 4)
    throw new AppError(
      'A verificação antivírus está ocupada. Tente novamente em instantes.',
      503,
    );
  activeScans++;
  try {
    await scan(
      scanner,
      [
        '--no-summary',
        ...(process.env.UGC_CLAMAV_DATABASE_PATH
          ? ['--database=' + process.env.UGC_CLAMAV_DATABASE_PATH]
          : []),
        `--max-filesize=${deliverableLimit / mebibyte}M`,
        // O ClamAV contabiliza o contêiner e os arquivos extraídos.
        `--max-scansize=${(deliverableLimit + zipExpandedLimit) / mebibyte}M`,
        '--max-files=10000',
        '--alert-exceeds-max=yes',
        ...filenames,
      ],
      { timeout: 120_000, windowsHide: true },
    );
  } catch (error) {
    if ((error as { code?: number }).code === 1) {
      throw AppError.badRequest(
        'O antivírus bloqueou o arquivo ou atingiu um limite de análise.',
      );
    }
    throw new AppError(
      'A verificação antivírus está indisponível. Tente novamente mais tarde.',
      503,
    );
  } finally {
    activeScans--;
  }
}
