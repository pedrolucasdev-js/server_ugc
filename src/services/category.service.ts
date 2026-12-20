import { AppError } from '../errors/app-error.js';
import {
  ICategory,
  ICategoryActor,
  ICategoryQueryDTO,
  ICategoryRepository,
  ICategoryService,
  ICreateCategoryDTO,
  IUpdateCategoryDTO,
} from '../interfaces/category.interface.js';

const STATUSES = ['active', 'inactive'];

/**
 * Regras da hierarquia:
 * - Categoria principal (parent_id nulo): só o usuário master cria, edita e exclui.
 * - Subcategoria (parent_id preenchido): qualquer vendedor cria dentro de uma
 *   categoria principal ativa; o vendedor edita e exclui só as que ele criou.
 *   O master pode gerenciar todas.
 * - São apenas dois níveis: subcategoria não tem subcategoria.
 * - A subcategoria herda o tipo de ativo (asset_type) da categoria principal.
 */
export class CategoryService implements ICategoryService {
  constructor(private readonly categoryRepository: ICategoryRepository) {}

  public async createCategory(
    dto: ICreateCategoryDTO,
    actor: ICategoryActor,
  ): Promise<ICategory> {
    const name = this.validateName(dto.name);
    const status = this.validateStatus(dto.status);
    const parentId = this.parseParentId(dto.parent_id);

    if (parentId === null) {
      if (!actor.isMaster) {
        throw AppError.forbidden(
          'Somente o usuário master pode cadastrar categorias principais. Cadastre uma subcategoria dentro de uma categoria existente.',
        );
      }
      if (!dto.asset_type || dto.asset_type.trim().length === 0) {
        throw AppError.badRequest(
          'O tipo de ativo (asset_type) da categoria é obrigatório.',
        );
      }

      await this.ensureNameAvailable(null, name);
      const slug = this.slugify(dto.slug || name);
      await this.ensureSlugAvailable(slug);

      return this.categoryRepository.create({
        name,
        slug,
        parent_id: null,
        created_by: actor.user_id,
        asset_type: dto.asset_type,
        description: dto.description,
        icon_url: dto.icon_url,
        status,
      });
    }

    const parent = await this.categoryRepository.findById(parentId);
    if (!parent) {
      throw AppError.notFound('A categoria principal informada não existe.');
    }
    if (parent.parent_id !== null) {
      throw AppError.badRequest(
        'Subcategorias só podem ser criadas dentro de uma categoria principal.',
      );
    }
    if (parent.status !== 'active' && !actor.isMaster) {
      throw AppError.badRequest(`A categoria "${parent.name}" está inativa.`);
    }

    await this.ensureNameAvailable(parent.category_id, name, parent.name);
    const slug = this.slugify(`${parent.slug}-${name}`);
    await this.ensureSlugAvailable(slug);

    return this.categoryRepository.create({
      name,
      slug,
      parent_id: parent.category_id,
      created_by: actor.user_id,
      asset_type: parent.asset_type,
      description: dto.description,
      icon_url: dto.icon_url,
      status,
    });
  }

  public async listCategories(query?: ICategoryQueryDTO): Promise<ICategory[]> {
    return this.categoryRepository.findAll(query);
  }

  public async getCategoryById(id: number): Promise<ICategory> {
    if (!id || isNaN(id) || id <= 0) {
      throw AppError.badRequest('ID de categoria inválido.');
    }

    const category = await this.categoryRepository.findById(id);
    if (!category) {
      throw AppError.notFound(`Categoria com id '${id}' não encontrada.`);
    }

    return category;
  }

  public async updateCategory(
    id: number,
    dto: IUpdateCategoryDTO,
    actor: ICategoryActor,
  ): Promise<ICategory> {
    const existing = await this.getCategoryById(id);
    this.ensureCanManage(existing, actor);

    if (
      dto.parent_id !== undefined &&
      this.parseParentId(dto.parent_id) !== existing.parent_id
    ) {
      throw AppError.badRequest(
        'Não é possível mover uma categoria para outro nível.',
      );
    }

    const data: Parameters<ICategoryRepository['update']>[1] = {};
    const isSubcategory = existing.parent_id !== null;

    if (dto.name !== undefined) {
      data.name = this.validateName(dto.name);
      if (data.name !== existing.name) {
        await this.ensureNameAvailable(
          existing.parent_id,
          data.name,
          existing.parent?.name,
          id,
        );
      }
    }

    if (isSubcategory) {
      // Slug da subcategoria acompanha o nome; o tipo de ativo vem da categoria principal.
      if (
        data.name !== undefined &&
        data.name !== existing.name &&
        existing.parent
      ) {
        data.slug = this.slugify(`${existing.parent.slug}-${data.name}`);
      }
    } else {
      if (dto.slug) {
        data.slug = this.slugify(dto.slug);
      } else if (data.name !== undefined && data.name !== existing.name) {
        data.slug = this.slugify(data.name);
      }
      if (dto.asset_type !== undefined && dto.asset_type.trim()) {
        data.asset_type = dto.asset_type;
      }
    }

    if (data.slug !== undefined && data.slug !== existing.slug) {
      await this.ensureSlugAvailable(data.slug, id);
    }
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.icon_url !== undefined) data.icon_url = dto.icon_url;
    if (dto.status !== undefined) data.status = this.validateStatus(dto.status);

    const updated = await this.categoryRepository.update(id, data);

    if (
      !isSubcategory &&
      data.asset_type &&
      data.asset_type !== existing.asset_type
    ) {
      await this.categoryRepository.updateChildrenAssetType(
        id,
        data.asset_type,
      );
    }

    return updated;
  }

  public async deleteCategory(
    id: number,
    actor: ICategoryActor,
  ): Promise<boolean> {
    const existing = await this.getCategoryById(id);
    this.ensureCanManage(existing, actor);

    if ((existing.children_count ?? 0) > 0) {
      throw AppError.conflict(
        `A categoria "${existing.name}" tem ${existing.children_count} subcategoria(s). Exclua as subcategorias antes.`,
      );
    }

    if (!actor.isMaster) {
      const others =
        await this.categoryRepository.countProductsFromOtherCreators(
          id,
          actor.user_id,
        );
      if (others > 0) {
        throw AppError.conflict(
          `A subcategoria "${existing.name}" está em uso por produtos de outros vendedores e não pode ser excluída.`,
        );
      }
    }

    return this.categoryRepository.delete(id);
  }

  private ensureCanManage(category: ICategory, actor: ICategoryActor) {
    if (actor.isMaster) return;
    if (category.parent_id === null) {
      throw AppError.forbidden(
        'Somente o usuário master pode alterar categorias principais.',
      );
    }
    if (category.created_by !== actor.user_id) {
      throw AppError.forbidden(
        'Você só pode alterar as subcategorias que cadastrou.',
      );
    }
  }

  private async ensureNameAvailable(
    parentId: number | null,
    name: string,
    parentName?: string,
    ignoreId?: number,
  ) {
    const existing = await this.categoryRepository.findByName(parentId, name);
    if (existing && existing.category_id !== ignoreId) {
      throw AppError.conflict(
        parentId === null
          ? `Já existe uma categoria chamada "${name}".`
          : `Já existe a subcategoria "${name}" em "${parentName ?? 'esta categoria'}".`,
      );
    }
  }

  private async ensureSlugAvailable(slug: string, ignoreId?: number) {
    if (!slug) {
      throw AppError.badRequest('O nome precisa ter letras ou números.');
    }
    if (slug.length > 150) {
      throw AppError.badRequest(
        'O identificador (slug) deve ter no máximo 150 caracteres.',
      );
    }
    const existing = await this.categoryRepository.findBySlug(slug);
    if (existing && existing.category_id !== ignoreId) {
      throw AppError.conflict(`Já existe uma categoria com o slug '${slug}'.`);
    }
  }

  private validateName(value: unknown): string {
    const name = typeof value === 'string' ? value.trim() : '';
    if (name.length < 2) {
      throw AppError.badRequest(
        'O nome da categoria deve ter no mínimo 2 caracteres.',
      );
    }
    if (name.length > 100) {
      throw AppError.badRequest(
        'O nome da categoria deve ter no máximo 100 caracteres.',
      );
    }
    return name;
  }

  private validateStatus(value: unknown): string {
    if (value === undefined || value === null || value === '') return 'active';
    if (typeof value !== 'string' || !STATUSES.includes(value)) {
      throw AppError.badRequest('Status inválido. Use "active" ou "inactive".');
    }
    return value;
  }

  private parseParentId(value: unknown): number | null {
    if (value === undefined || value === null || value === '') return null;
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw AppError.badRequest('Categoria principal inválida.');
    }
    return id;
  }

  private slugify(text: string): string {
    return text
      .toString()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '');
  }
}
