import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const count = await prisma.category.count();
  console.log(`Categorias existentes no banco: ${count}`);

  if (count === 0) {
    const defaultCats = [
      {
        name: 'Chapéus e Cabelos',
        slug: 'chapeus-cabelos',
        asset_type: 'hat',
        description:
          'Chapéus, bonés, elmos e cabelos estilizados para avatares Roblox.',
        status: 'active',
      },
      {
        name: 'Camisas e Casacos',
        slug: 'camisas-casacos',
        asset_type: 'shirt',
        description:
          'Camisas 2D clássicas e casacos 3D em camadas (Layered Clothing).',
        status: 'active',
      },
      {
        name: 'Calças e Shorts',
        slug: 'calcas-shorts',
        asset_type: 'pants',
        description: 'Calças, bermudas e saias personalizadas para avatares.',
        status: 'active',
      },
      {
        name: 'Acessórios Faciais e Cabeça',
        slug: 'acessorios-faciais',
        asset_type: 'accessory',
        description: 'Óculos, máscaras, bandanas e brincos.',
        status: 'active',
      },
      {
        name: 'Acessórios de Costas e Cintura',
        slug: 'acessorios-costas',
        asset_type: 'accessory',
        description: 'Asas, espadas nas costas, mochilas e caudas.',
        status: 'active',
      },
      {
        name: 'Equipamentos e Ferramentas (Gears)',
        slug: 'equipamentos-gears',
        asset_type: 'gear',
        description:
          'Espadas, varinhas mágicas, poções e ferramentas interativas para Roblox.',
        status: 'active',
      },
      {
        name: 'Outros Itens e Modelos 3D',
        slug: 'outros-itens-3d',
        asset_type: 'other',
        description:
          'Modelos de mapa, objetos de cenário e pacotes completos em formato Roblox .rbxm.',
        status: 'active',
      },
    ];

    for (const cat of defaultCats) {
      await prisma.category.create({ data: cat });
    }
    console.log('7 categorias padrão do Roblox foram cadastradas com sucesso!');
  } else {
    console.log('Categorias já cadastradas, nenhuma ação necessária.');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
