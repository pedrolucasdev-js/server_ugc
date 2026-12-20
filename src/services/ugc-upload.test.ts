import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import fastifyJwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import { ZipArchive } from 'archiver';
import Fastify from 'fastify';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { errorHandler } from '../errors/app-error.js';
import { uploadRoutes } from '../routes/upload.routes.js';
import {
  resolveUploadPath,
  validateProductAttachments,
} from './product-attachments.js';
import {
  inspectZip,
  stripUnsupportedZipEntries,
} from './ugc-upload-validation.js';

vi.mock('node:child_process', () => ({
  execFile: vi.fn((_command, _args, _options, callback) => callback(null, '')),
}));

const app = Fastify();
const created: string[] = [];
let temp: string;

beforeAll(async () => {
  temp = await mkdtemp(path.join(tmpdir(), 'ugc-test-'));
  app.setErrorHandler(errorHandler);
  await app.register(fastifyJwt, { secret: 'test-secret' });
  await app.register(multipart);
  await app.register(uploadRoutes);
  await app.ready();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    created
      .splice(0)
      .flatMap((url) => [
        unlink(resolveUploadPath(url)!),
        unlink(path.resolve('.upload-owners', path.posix.basename(url))),
      ]),
  );
});

afterAll(async () => {
  await app.close();
  await rm(temp, { recursive: true, force: true });
});

function upload(
  url: string,
  files: { filename: string; contents: string; type?: string }[],
  authenticated = true,
) {
  const boundary = randomUUID();
  const payload =
    files
      .map(
        ({ filename, contents, type }) =>
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type ?? 'application/octet-stream'}\r\n\r\n${contents}\r\n`,
      )
      .join('') + `--${boundary}--\r\n`;
  return app.inject({
    method: 'POST',
    url,
    payload,
    headers: {
      'content-type': 'multipart/form-data; boundary=' + boundary,
      ...(authenticated
        ? {
            authorization:
              'Bearer ' + app.jwt.sign({ user_id: 1, role: 'creator' }),
          }
        : {}),
    },
  });
}

async function zip(files: Record<string, string>) {
  const archive = new ZipArchive();
  const chunks: Buffer[] = [];
  archive.on('data', (chunk: Buffer) => chunks.push(chunk));
  for (const [name, data] of Object.entries(files))
    archive.append(data, { name });
  await archive.finalize();
  const filename = path.join(temp, randomUUID() + '.zip');
  await writeFile(filename, Buffer.concat(chunks));
  return filename;
}

describe('upload UGC', () => {
  it('retira do ZIP os formatos não aceitos e mantém os modelos', async () => {
    const fbx = 'Kaydara FBX Binary  \0' + 'x'.repeat(64);
    const pacote = await zip({
      'Pacote/Exemplos/gato.fbx': fbx,
      'Pacote/LEIA-ME.txt': 'Instruções',
      'Pacote/Codigo/addon/__init__.py': 'print(1)',
      'Pacote/Codigo/addon/blender_manifest.toml': 'id = "x"',
      'Pacote/addon.zip': 'PK',
    });
    const removidos = await stripUnsupportedZipEntries(pacote, [
      'fbx',
      'txt',
      'zip',
    ]);
    expect(removidos.sort()).toEqual([
      'Pacote/Codigo/addon/__init__.py',
      'Pacote/Codigo/addon/blender_manifest.toml',
      'Pacote/addon.zip',
    ]);
    expect((await inspectZip(pacote, ['fbx', 'txt', 'zip'])).sort()).toEqual([
      'fbx',
      'txt',
    ]);
    expect(
      await stripUnsupportedZipEntries(pacote, ['fbx', 'txt', 'zip']),
    ).toEqual([]);
  });

  it('recusa o ZIP quando nenhum arquivo tem formato aceito', async () => {
    const pacote = await zip({ 'codigo.py': 'print(1)' });
    await expect(stripUnsupportedZipEntries(pacote, ['fbx'])).rejects.toThrow(
      'nenhum arquivo em formato aceito',
    );
  });

  it('aceita vídeo MP4 no cadastro autenticado e rejeita formatos de imagem', async () => {
    const clip = [
      {
        filename: 'demonstracao.mp4',
        contents: '\x00\x00\x00\x18ftypisom',
        type: 'video/mp4',
      },
    ];
    expect((await upload('/product-video', clip, false)).statusCode).toBe(401);
    expect(
      (
        await upload('/product-video', [
          { filename: 'capa.png', contents: 'imagem' },
        ])
      ).statusCode,
    ).toBe(400);

    const response = await upload('/product-video', clip);
    expect(response.statusCode).toBe(201);
    const { url } = response.json().data;
    try {
      expect(url).toMatch(/^\/uploads\/images\/img_[\w-]+\.mp4$/);
    } finally {
      await unlink(resolveUploadPath(url)!);
    }
  });

  it('rejeita mídia ativa mesmo quando o cliente declara um MIME de imagem', async () => {
    const result = await upload(
      '/image',
      [{ filename: 'preview.png', contents: '<svg/>', type: 'image/png' }],
      false,
    );
    expect(result.statusCode).toBe(400);
  });

  it('exige autenticação e antivírus para os arquivos entregáveis', async () => {
    vi.stubEnv('UGC_CLAMSCAN_PATH', '');
    const files = [{ filename: 'sistema.lua', contents: 'return 42' }];
    expect(
      (await upload('/model-3d?asset_type=scripts', files, false)).statusCode,
    ).toBe(401);
    expect(
      (await upload('/model-3d?asset_type=scripts', files)).statusCode,
    ).toBe(503);
  });

  it('aceita entregáveis sem antivírus só quando UGC_ANTIVIRUS_OPTIONAL está ativo', async () => {
    vi.stubEnv('UGC_CLAMSCAN_PATH', '');
    vi.stubEnv('UGC_ANTIVIRUS_OPTIONAL', 'true');
    const result = await upload('/models-3d?asset_type=scripts', [
      { filename: 'sistema.lua', contents: 'return 42' },
    ]);
    expect(result.statusCode).toBe(201);
    created.push(
      ...result.json().data.files.map((file: { url: string }) => file.url),
    );
  });

  it('valida os anexos da categoria antes de publicar', async () => {
    vi.stubEnv('UGC_CLAMSCAN_PATH', 'scanner-test-double');
    const result = await upload('/models-3d?asset_type=scripts', [
      { filename: 'sistema.lua', contents: 'return 42' },
      { filename: 'guia.txt', contents: 'Instruções de instalação' },
    ]);
    expect(result.statusCode).toBe(201);
    const { files } = result.json().data;
    created.push(...files.map((file: { url: string }) => file.url));
    await expect(
      validateProductAttachments(
        { asset_type: 'scripts', model_3d_files: files },
        false,
      ),
    ).resolves.toBeUndefined();
    await expect(
      validateProductAttachments(
        { asset_type: 'scripts', model_3d_files: files.slice(0, 1) },
        false,
      ),
    ).rejects.toThrow('Documentação');
  });

  it('mantém a prévia do entregável restrita à conta que fez o upload', async () => {
    vi.stubEnv('UGC_CLAMSCAN_PATH', 'scanner-test-double');
    const result = await upload('/model-3d', [
      {
        filename: 'objeto.obj',
        contents: 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3',
      },
    ]);
    expect(result.statusCode).toBe(201);
    const { url, stored_filename } = result.json().data;
    created.push(url);
    const preview = '/model-preview/' + stored_filename;
    expect((await app.inject(preview)).statusCode).toBe(403);
    expect(
      (
        await app.inject({
          url: preview,
          headers: {
            authorization:
              'Bearer ' + app.jwt.sign({ user_id: 2, role: 'buyer' }),
          },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          url: preview,
          headers: {
            authorization:
              'Bearer ' + app.jwt.sign({ user_id: 1, role: 'creator' }),
          },
        })
      ).statusCode,
    ).toBe(200);
  });

  it('inspeciona cada entrada dos ZIPs e bloqueia arquivos incompatíveis', async () => {
    const valid = await zip({
      'codigo/sistema.luau': 'return 42',
      'guia.txt': 'Instruções',
    });
    expect(await inspectZip(valid, ['luau', 'txt'])).toEqual(['luau', 'txt']);
    const invalid = await zip({ 'guia.txt': '<html>Conteúdo ativo</html>' });
    await expect(inspectZip(invalid, ['txt'])).rejects.toThrow('ZIP inválido');
    const executable = await zip({ 'setup.exe': 'arquivo de teste' });
    await expect(inspectZip(executable, ['txt'])).rejects.toThrow(
      'ZIP inválido',
    );
  });

  it('aceita ZIPs com até 1.000 entradas e identifica quando o limite é excedido', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 1000 }, (_, index) => [
        `item-${index}.txt`,
        'Descrição',
      ]),
    );
    const valid = await zip(files);
    expect(await inspectZip(valid, ['txt'])).toEqual(['txt']);

    const oversized = await zip({ ...files, 'extra.txt': 'Descrição' });
    await expect(inspectZip(oversized, ['txt'])).rejects.toMatchObject({
      statusCode: 413,
      message: expect.stringContaining('1000 entradas'),
    });
  });

  it('aceita referências a texturas locais em subpastas e recusa referências externas ou acima da pasta do modelo', async () => {
    vi.stubEnv('UGC_CLAMSCAN_PATH', 'scanner-test-double');
    const model = (uri: string) => [
      {
        filename: 'cidade.gltf',
        contents: JSON.stringify({
          asset: { version: '2.0' },
          images: [{ uri }],
        }),
      },
    ];
    const result = await upload(
      '/model-3d?asset_type=maps',
      model('texturas/Meu%20Mapa.png'),
    );
    expect(result.statusCode).toBe(201);
    created.push(result.json().data.url);
    for (const uri of [
      'https://example.com/mapa.png',
      '../mapa.png',
      '%2e%2e/mapa.png',
      'dir%2fmapa.png',
    ]) {
      expect(
        (await upload('/model-3d?asset_type=maps', model(uri))).statusCode,
      ).toBe(400);
    }
  });
});
