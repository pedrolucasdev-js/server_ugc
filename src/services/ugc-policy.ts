export const imageFormats = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const video = ['mp4', 'webm'];
const docs = ['pdf', 'txt', 'md'];
const roblox = ['rbxm', 'rbxmx'];
const models = [
  ...roblox,
  'rbx',
  'glb',
  'gltf',
  'obj',
  'fbx',
  'blend',
  'dae',
  'stl',
  'ply',
  '3ds',
  'mtl',
  'bin',
];
const textures = [...imageFormats, 'tga', 'psd', 'dds', 'hdr', 'exr', 'bmp'];
const modelTextures = [...imageFormats, 'tga', 'bmp'];
const general = [...models, ...textures, ...docs, ...video, 'zip'];

function category(
  label: string,
  primary: [string, string[]],
  required: [string, string[]][],
  guidance: string,
  extra: string[] = [],
) {
  return {
    label,
    required: [primary, ...required],
    formats: Array.from(
      new Set([
        ...primary[1],
        ...required.flatMap(([, formats]) => formats),
        ...extra,
        'zip',
      ]),
    ),
    guidance,
  };
}

export const ugcCategories = {
  scripts: category(
    'Scripts e sistemas',
    ['Código-fonte', ['lua', 'luau']],
    [['Documentação', docs]],
    'Envie código legível e declare dependências, serviços e instruções de instalação. Não use loaders desconhecidos.',
    roblox,
  ),
  animations: category(
    'Pacotes de animações',
    ['Arquivos da animação', ['fbx', ...roblox]],
    [
      ['Vídeo demonstrativo', video],
      ['Lista e instruções', docs],
    ],
    'Descreva quais animações o pacote contém e informe a quantidade total.',
    modelTextures,
  ),
  effects: category(
    'Efeitos visuais',
    ['Arquivo do efeito', roblox],
    [
      ['Vídeo demonstrativo', video],
      ['Documentação', docs],
    ],
    'Informe o desempenho no celular, a quantidade de partículas, os dispositivos testados e as texturas e scripts incluídos.',
    ['png', 'tga', 'lua', 'luau'],
  ),
  maps: category(
    'Mapas e cidades',
    ['Arquivo do mapa', ['rbxl', 'rbxlx', ...roblox, 'fbx', 'gltf', 'glb']],
    [
      ['Imagens', imageFormats],
      ['Documentação', docs],
    ],
    'Informe tamanho, estilo, iluminação, sistemas, modelos externos, otimização e plataformas testadas.',
    [...video, 'bin', ...modelTextures],
  ),
  textures: category(
    'Texturas',
    ['Arquivos de textura', textures],
    [['Licença', docs]],
    'Informe resolução, transparência, quantidade e se as texturas são repetíveis. Envie uma imagem de capa e inclua a licença.',
  ),
};

export function getUgcCategory(type: string) {
  return Object.hasOwn(ugcCategories, type)
    ? ugcCategories[type as keyof typeof ugcCategories]
    : undefined;
}

export function formatsFor(type: string) {
  return getUgcCategory(type)?.formats ?? general;
}

export function extensionOf(filename: string) {
  return filename.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? '';
}

export function ugcRequirements(
  type: string,
  files: string[],
  images: string[],
  draft: boolean,
) {
  const rules = getUgcCategory(type);
  if (!rules) return '';
  const formats = files.map(extensionOf);
  if (formats.some((format) => !rules.formats.includes(format)))
    return 'Remova os anexos incompatíveis com a categoria.';
  if (draft) return '';

  const missing = rules.required
    .filter(
      ([, accepted]) =>
        !formats.some((format) => accepted.includes(format)) &&
        !formats.includes('zip') &&
        !(type === 'maps' && accepted === imageFormats && images.length > 0),
    )
    .map(([label]) => label);
  if (type === 'textures' && images.length === 0)
    missing.push('Imagem de prévia');
  return missing.length
    ? 'Anexos obrigatórios pendentes — ' + missing.join(', ') + '.'
    : '';
}
