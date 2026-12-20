import { beforeEach, describe, expect, it } from 'vitest';
import { CategoryService } from './category.service.js';
import type {
  ICategory,
  ICategoryCreateData,
  ICategoryRepository,
  ICategoryUpdateData,
} from '../interfaces/category.interface.js';

const master = { user_id: 1, isMaster: true };
const seller = { user_id: 2, isMaster: false };
const otherSeller = { user_id: 3, isMaster: false };

class MemoryCategoryRepository implements ICategoryRepository {
  rows: ICategory[] = [];
  otherCreatorProducts = 0;
  private nextId = 1;

  async create(data: ICategoryCreateData) {
    const row: ICategory = {
      category_id: this.nextId++,
      parent_id: data.parent_id,
      created_by: data.created_by,
      name: data.name,
      slug: data.slug,
      asset_type: data.asset_type,
      description: data.description ?? null,
      icon_url: data.icon_url ?? null,
      status: data.status ?? 'active',
      created_at: new Date(),
      updated_at: new Date(),
    };
    this.rows.push(row);
    return this.decorate(row);
  }
  async findAll() {
    return this.rows.map((r) => this.decorate(r));
  }
  async findById(id: number) {
    const row = this.rows.find((r) => r.category_id === id);
    return row ? this.decorate(row) : null;
  }
  async findBySlug(slug: string) {
    const row = this.rows.find((r) => r.slug === slug);
    return row ? this.decorate(row) : null;
  }
  async findByName(parentId: number | null, name: string) {
    const row = this.rows.find(
      (r) => r.parent_id === parentId && r.name === name,
    );
    return row ? this.decorate(row) : null;
  }
  async countProductsFromOtherCreators() {
    return this.otherCreatorProducts;
  }
  async update(id: number, data: ICategoryUpdateData) {
    const row = this.rows.find((r) => r.category_id === id)!;
    Object.assign(
      row,
      Object.fromEntries(
        Object.entries(data).filter(([, v]) => v !== undefined),
      ),
    );
    return this.decorate(row);
  }
  async updateChildrenAssetType(parentId: number, assetType: string) {
    this.rows
      .filter((r) => r.parent_id === parentId)
      .forEach((r) => (r.asset_type = assetType));
  }
  async delete(id: number) {
    this.rows = this.rows.filter((r) => r.category_id !== id);
    return true;
  }
  private decorate(row: ICategory): ICategory {
    const parent = this.rows.find((r) => r.category_id === row.parent_id);
    return {
      ...row,
      parent: parent
        ? {
            category_id: parent.category_id,
            name: parent.name,
            slug: parent.slug,
          }
        : null,
      children_count: this.rows.filter((r) => r.parent_id === row.category_id)
        .length,
    };
  }
}

describe('CategoryService — categorias e subcategorias', () => {
  let repo: MemoryCategoryRepository;
  let service: CategoryService;

  beforeEach(() => {
    repo = new MemoryCategoryRepository();
    service = new CategoryService(repo);
  });

  it('só o master cria categoria principal', async () => {
    await expect(
      service.createCategory({ name: 'Cabeça', asset_type: 'hat' }, seller),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
    const head = await service.createCategory(
      { name: 'Cabeça', asset_type: 'hat' },
      master,
    );
    expect(head).toMatchObject({ parent_id: null, slug: 'cabeca' });
  });

  it('vendedor cria subcategoria que herda o tipo da categoria principal', async () => {
    const head = await service.createCategory(
      { name: 'Cabeça', asset_type: 'hat' },
      master,
    );
    const hats = await service.createCategory(
      { name: 'Chapéus', parent_id: head.category_id, asset_type: 'gear' },
      seller,
    );
    expect(hats).toMatchObject({
      parent_id: head.category_id,
      created_by: seller.user_id,
      asset_type: 'hat',
      slug: 'cabeca-chapeus',
    });
  });

  it('não permite subcategoria dentro de subcategoria nem nome repetido na mesma categoria', async () => {
    const head = await service.createCategory(
      { name: 'Cabeça', asset_type: 'hat' },
      master,
    );
    const hats = await service.createCategory(
      { name: 'Chapéus', parent_id: head.category_id },
      seller,
    );
    await expect(
      service.createCategory(
        { name: 'Bonés', parent_id: hats.category_id },
        seller,
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.createCategory(
        { name: 'Chapéus', parent_id: head.category_id },
        otherSeller,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('o mesmo nome pode existir em categorias principais diferentes', async () => {
    const head = await service.createCategory(
      { name: 'Cabeça', asset_type: 'hat' },
      master,
    );
    const torso = await service.createCategory(
      { name: 'Tronco', asset_type: 'shirt' },
      master,
    );
    await service.createCategory(
      { name: 'Acessórios', parent_id: head.category_id },
      seller,
    );
    const torsoAccessories = await service.createCategory(
      { name: 'Acessórios', parent_id: torso.category_id },
      seller,
    );
    expect(torsoAccessories.slug).toBe('tronco-acessorios');
  });

  it('vendedor só altera e exclui as próprias subcategorias', async () => {
    const head = await service.createCategory(
      { name: 'Cabeça', asset_type: 'hat' },
      master,
    );
    const hair = await service.createCategory(
      { name: 'Cabelos', parent_id: head.category_id },
      seller,
    );

    await expect(
      service.updateCategory(head.category_id, { name: 'Head' }, seller),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      service.updateCategory(
        hair.category_id,
        { name: 'Perucas' },
        otherSeller,
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
    });

    const renamed = await service.updateCategory(
      hair.category_id,
      { name: 'Cabelos longos' },
      seller,
    );
    expect(renamed.slug).toBe('cabeca-cabelos-longos');

    repo.otherCreatorProducts = 1;
    await expect(
      service.deleteCategory(hair.category_id, seller),
    ).rejects.toMatchObject({ statusCode: 409 });
    repo.otherCreatorProducts = 0;
    await expect(
      service.deleteCategory(hair.category_id, seller),
    ).resolves.toBe(true);
  });

  it('bloqueia excluir categoria principal com subcategorias e propaga o tipo de ativo', async () => {
    const head = await service.createCategory(
      { name: 'Cabeça', asset_type: 'hat' },
      master,
    );
    const hats = await service.createCategory(
      { name: 'Chapéus', parent_id: head.category_id },
      seller,
    );

    await expect(
      service.deleteCategory(head.category_id, master),
    ).rejects.toMatchObject({ statusCode: 409 });

    await service.updateCategory(
      head.category_id,
      { asset_type: 'accessory' },
      master,
    );
    expect((await repo.findById(hats.category_id))?.asset_type).toBe(
      'accessory',
    );
  });
});
