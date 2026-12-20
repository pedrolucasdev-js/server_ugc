import { Prisma } from '@prisma/client';
import {
  ICategory,
  ICategoryCreateData,
  ICategoryQueryDTO,
  ICategoryRepository,
  ICategoryUpdateData,
} from '../interfaces/category.interface.js';
import { prisma } from '../lib/prisma.js';

const categoryInclude = {
  _count: { select: { products: true, children: true } },
  parent: { select: { category_id: true, name: true, slug: true } },
  creator: { select: { username: true } },
} satisfies Prisma.CategoryInclude;

type CategoryRow = Prisma.CategoryGetPayload<{
  include: typeof categoryInclude;
}>;

export class CategoryRepository implements ICategoryRepository {
  public async create(data: ICategoryCreateData): Promise<ICategory> {
    const category = await prisma.category.create({
      data: {
        name: data.name.trim(),
        slug: data.slug.trim(),
        parent_id: data.parent_id,
        created_by: data.created_by,
        asset_type: data.asset_type.trim(),
        description: data.description ? data.description.trim() : null,
        icon_url: data.icon_url ? data.icon_url.trim() : null,
        status: data.status ?? 'active',
      },
      include: categoryInclude,
    });

    return this.mapToCategory(category);
  }

  public async findAll(query?: ICategoryQueryDTO): Promise<ICategory[]> {
    const where: Prisma.CategoryWhereInput = {};

    if (query?.status) {
      where.status = query.status;
    }

    if (query?.asset_type) {
      where.asset_type = query.asset_type;
    }

    if (query?.parent_id === 'root') {
      where.parent_id = null;
    } else if (query?.parent_id && Number(query.parent_id) > 0) {
      where.parent_id = Number(query.parent_id);
    }

    if (query?.created_by && Number(query.created_by) > 0) {
      where.created_by = Number(query.created_by);
    }

    if (query?.search) {
      const term = query.search.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
      ];
    }

    const categories = await prisma.category.findMany({
      where,
      orderBy: [{ name: 'asc' }],
      include: categoryInclude,
    });

    return categories.map((c) => this.mapToCategory(c));
  }

  public async findById(id: number): Promise<ICategory | null> {
    const category = await prisma.category.findUnique({
      where: { category_id: id },
      include: categoryInclude,
    });

    return category ? this.mapToCategory(category) : null;
  }

  public async findBySlug(slug: string): Promise<ICategory | null> {
    const category = await prisma.category.findUnique({
      where: { slug },
      include: categoryInclude,
    });

    return category ? this.mapToCategory(category) : null;
  }

  public async findByName(
    parentId: number | null,
    name: string,
  ): Promise<ICategory | null> {
    const category = await prisma.category.findFirst({
      where: { parent_id: parentId, name: name.trim() },
      include: categoryInclude,
    });

    return category ? this.mapToCategory(category) : null;
  }

  public async countProductsFromOtherCreators(
    categoryId: number,
    creatorId: number,
  ): Promise<number> {
    return prisma.product.count({
      where: {
        category_id: categoryId,
        OR: [{ creator_id: { not: creatorId } }, { creator_id: null }],
      },
    });
  }

  public async update(
    id: number,
    data: ICategoryUpdateData,
  ): Promise<ICategory> {
    const updateData: Prisma.CategoryUpdateInput = {};

    if (data.name !== undefined) updateData.name = data.name.trim();
    if (data.slug !== undefined) updateData.slug = data.slug.trim();
    if (data.asset_type !== undefined)
      updateData.asset_type = data.asset_type.trim();
    if (data.description !== undefined) {
      updateData.description = data.description
        ? data.description.trim()
        : null;
    }
    if (data.icon_url !== undefined) {
      updateData.icon_url = data.icon_url ? data.icon_url.trim() : null;
    }
    if (data.status !== undefined) updateData.status = data.status;

    const category = await prisma.category.update({
      where: { category_id: id },
      data: updateData,
      include: categoryInclude,
    });

    return this.mapToCategory(category);
  }

  public async updateChildrenAssetType(
    parentId: number,
    assetType: string,
  ): Promise<void> {
    await prisma.category.updateMany({
      where: { parent_id: parentId },
      data: { asset_type: assetType },
    });
  }

  public async delete(id: number): Promise<boolean> {
    await prisma.category.delete({
      where: { category_id: id },
    });
    return true;
  }

  private mapToCategory(c: CategoryRow): ICategory {
    return {
      category_id: c.category_id,
      parent_id: c.parent_id,
      parent: c.parent
        ? {
            category_id: c.parent.category_id,
            name: c.parent.name,
            slug: c.parent.slug,
          }
        : null,
      created_by: c.created_by,
      created_by_username: c.creator?.username ?? null,
      name: c.name,
      slug: c.slug,
      asset_type: c.asset_type,
      description: c.description,
      icon_url: c.icon_url,
      status: c.status,
      created_at: c.created_at,
      updated_at: c.updated_at,
      products_count: c._count?.products ?? 0,
      children_count: c._count?.children ?? 0,
    };
  }
}
