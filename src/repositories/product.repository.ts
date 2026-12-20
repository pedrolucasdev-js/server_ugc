import { resolveUploadPath } from '../services/product-attachments.js';
import fs from 'fs';
import { Prisma } from '@prisma/client';
import type { Category, Product, User } from '@prisma/client';
import {
  AssetType,
  ICreateProductDTO,
  IProduct,
  IProductDeleteResult,
  IProductQueryDTO,
  IProductRepository,
  IUpdateProductDTO,
  ProductStatus,
  IProduct3DFile,
} from '../interfaces/product.interface.js';
import { prisma } from '../lib/prisma.js';

type ProductRecord = Product & {
  creator?:
    | (Pick<User, 'user_id' | 'username' | 'avatar_url'> &
        Partial<
          Pick<
            User,
            | 'banner_url'
            | 'bio'
            | 'roblox_user_id'
            | 'roblox_profile_url'
            | 'created_at'
          >
        >)
    | null;
  category?:
    | (Category & {
        parent?: Pick<Category, 'category_id' | 'name' | 'slug'> | null;
      })
    | null;
};

export class ProductRepository implements IProductRepository {
  public async create(data: ICreateProductDTO): Promise<IProduct> {
    const rawThumb = data.thumbnail_url ? data.thumbnail_url.trim() : null;
    const rawFront = data.image_front_url ? data.image_front_url.trim() : null;
    let previewImagesStr: string | null = null;
    let firstPreviewImage: string | null = null;

    if (data.preview_images) {
      if (typeof data.preview_images === 'string') {
        previewImagesStr = data.preview_images;
        try {
          const parsed = JSON.parse(data.preview_images);
          if (
            Array.isArray(parsed) &&
            parsed.length > 0 &&
            typeof parsed[0] === 'string'
          ) {
            firstPreviewImage = parsed[0];
          }
        } catch {
          /* JSON inválido: mantém o valor padrão */
        }
      } else if (Array.isArray(data.preview_images)) {
        previewImagesStr = JSON.stringify(data.preview_images);
        if (
          data.preview_images.length > 0 &&
          typeof data.preview_images[0] === 'string'
        ) {
          firstPreviewImage = data.preview_images[0];
        }
      }
    }

    const effectiveThumb = rawThumb || rawFront || firstPreviewImage || null;
    const effectiveFront = rawFront || rawThumb || firstPreviewImage || null;

    let model3DFilesStr: string | null = null;
    let primaryFile: {
      url?: string;
      filename?: string;
      format?: string | null;
      filesize?: number | null;
    } | null = null;

    if (data.model_3d_files) {
      if (typeof data.model_3d_files === 'string') {
        model3DFilesStr = data.model_3d_files;
        try {
          const parsed = JSON.parse(data.model_3d_files);
          if (Array.isArray(parsed) && parsed.length > 0) {
            primaryFile = parsed[0];
          }
        } catch {
          /* JSON inválido: mantém o valor padrão */
        }
      } else if (
        Array.isArray(data.model_3d_files) &&
        data.model_3d_files.length > 0
      ) {
        model3DFilesStr = JSON.stringify(data.model_3d_files);
        primaryFile = data.model_3d_files[0] ?? null;
      }
    } else if (data.model_3d_url) {
      const fallbackFile = {
        url: data.model_3d_url.trim(),
        filename: data.model_3d_filename
          ? data.model_3d_filename.trim()
          : 'modelo_3d',
        format: data.model_3d_format
          ? data.model_3d_format.trim().toLowerCase()
          : null,
        filesize: data.model_3d_filesize ?? null,
      };
      model3DFilesStr = JSON.stringify([fallbackFile]);
      primaryFile = fallbackFile;
    }

    const effective3dUrl = data.model_3d_url
      ? data.model_3d_url.trim()
      : primaryFile?.url || null;
    const effective3dFilename = data.model_3d_filename
      ? data.model_3d_filename.trim()
      : primaryFile?.filename || null;
    const effective3dFormat = data.model_3d_format
      ? data.model_3d_format.trim().toLowerCase()
      : primaryFile?.format || null;
    const effective3dFilesize =
      data.model_3d_filesize ?? primaryFile?.filesize ?? null;

    const product = await prisma.product.create({
      data: {
        title: data.title.trim(),
        description: data.description ? data.description.trim() : null,
        price: data.price,
        currency: data.currency ? data.currency.trim().toUpperCase() : 'BRL',
        roblox_asset_id: data.roblox_asset_id
          ? data.roblox_asset_id.trim()
          : null,
        asset_type: data.asset_type,
        thumbnail_url: effectiveThumb,
        image_front_url: effectiveFront,
        image_back_url: data.image_back_url ? data.image_back_url.trim() : null,
        image_left_url: data.image_left_url ? data.image_left_url.trim() : null,
        image_right_url: data.image_right_url
          ? data.image_right_url.trim()
          : null,
        preview_images: previewImagesStr,
        preview_videos: data.preview_videos?.length
          ? JSON.stringify(data.preview_videos)
          : null,
        model_3d_url: effective3dUrl,
        model_3d_filename: effective3dFilename,
        model_3d_format: effective3dFormat,
        model_3d_filesize: effective3dFilesize,
        model_3d_files: model3DFilesStr,
        status: data.status ?? 'draft',
        tags: data.tags
          ? typeof data.tags === 'string'
            ? data.tags
            : JSON.stringify(data.tags)
          : null,
        category_id: data.category_id ? Number(data.category_id) : null,
        creator_id: data.creator_id ? Number(data.creator_id) : null,
      },
      include: {
        creator: {
          select: { user_id: true, username: true, avatar_url: true },
        },
        category: {
          include: {
            parent: { select: { category_id: true, name: true, slug: true } },
          },
        },
      },
    });

    return this.mapToProduct(product);
  }

  public async findAll(
    query?: IProductQueryDTO,
  ): Promise<{ products: IProduct[]; total: number }> {
    const where: Prisma.ProductWhereInput = {};

    if (query?.status) {
      if (query.status !== 'all') {
        where.status = query.status as ProductStatus;
      }
    } else {
      where.status = { not: 'archived' };
    }
    if (query?.asset_type) {
      where.asset_type = query.asset_type;
    }
    if (query?.category_id) {
      // Categoria principal traz também os produtos das suas subcategorias.
      const categoryId = Number(query.category_id);
      where.AND = [
        {
          OR: [
            { category_id: categoryId },
            { category: { parent_id: categoryId } },
          ],
        },
      ];
    }
    if (query?.creator_id) {
      where.creator_id = query.creator_id;
    }
    const term = query?.search?.trim();
    if (term) {
      where.OR = [
        { title: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { creator: { username: { contains: term, mode: 'insensitive' } } },
        { roblox_asset_id: { equals: term } },
      ];
    }

    if (
      typeof query?.minPrice === 'number' ||
      typeof query?.maxPrice === 'number'
    ) {
      where.price = {};
      if (typeof query?.minPrice === 'number') where.price.gte = query.minPrice;
      if (typeof query?.maxPrice === 'number') where.price.lte = query.maxPrice;
    }

    const limit =
      query?.limit && query.limit > 0 ? Math.min(Number(query.limit), 100) : 10;
    const offset = query?.offset && query.offset > 0 ? query.offset : 0;

    let orderBy: Prisma.ProductOrderByWithRelationInput = {
      created_at: 'desc',
    };
    if (query?.sortBy === 'oldest') orderBy = { created_at: 'asc' };
    else if (query?.sortBy === 'price_asc') orderBy = { price: 'asc' };
    else if (query?.sortBy === 'price_desc') orderBy = { price: 'desc' };
    else if (query?.sortBy === 'title_asc') orderBy = { title: 'asc' };
    else if (query?.sortBy === 'title_desc') orderBy = { title: 'desc' };

    const productsQuery = prisma.product.findMany({
      where,
      skip: offset,
      take: limit,
      orderBy: [orderBy, { item_id: 'desc' }],
      include: {
        creator: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            banner_url: true,
            bio: true,
            roblox_user_id: true,
            roblox_profile_url: true,
            created_at: true,
          },
        },
        category: {
          include: {
            parent: { select: { category_id: true, name: true, slug: true } },
          },
        },
      },
    });

    const [products, total] = await Promise.all([
      productsQuery,
      prisma.product.count({ where }),
    ]);

    return {
      products: products.map((p) => this.mapToProduct(p)),
      total,
    };
  }

  public async findById(id: number): Promise<IProduct | null> {
    const product = await prisma.product.findUnique({
      where: { item_id: id },
      include: {
        creator: {
          select: {
            user_id: true,
            username: true,
            avatar_url: true,
            banner_url: true,
            bio: true,
            roblox_user_id: true,
            roblox_profile_url: true,
            created_at: true,
          },
        },
        category: {
          include: {
            parent: { select: { category_id: true, name: true, slug: true } },
          },
        },
      },
    });

    return product ? this.mapToProduct(product) : null;
  }

  public async updateProduct(
    id: number,
    data: IUpdateProductDTO,
  ): Promise<IProduct> {
    const effectiveThumb =
      data.thumbnail_url !== undefined
        ? data.thumbnail_url
          ? data.thumbnail_url.trim()
          : null
        : undefined;
    const effectiveFront =
      data.image_front_url !== undefined
        ? data.image_front_url
          ? data.image_front_url.trim()
          : null
        : undefined;

    const finalThumb =
      effectiveThumb !== undefined
        ? effectiveThumb
        : effectiveFront || undefined;
    const finalFront =
      effectiveFront !== undefined
        ? effectiveFront
        : effectiveThumb || undefined;

    const first3dFile =
      Array.isArray(data.model_3d_files) && data.model_3d_files.length > 0
        ? data.model_3d_files[0]
        : null;

    const product = await prisma.product.update({
      where: { item_id: id, status: { not: 'reserved' } },
      include: {
        creator: {
          select: { user_id: true, username: true, avatar_url: true },
        },
        category: {
          include: {
            parent: { select: { category_id: true, name: true, slug: true } },
          },
        },
      },
      data: {
        title: data.title ? data.title.trim() : undefined,
        description: data.description ? data.description.trim() : undefined,
        price: data.price,
        currency: data.currency
          ? data.currency.trim().toUpperCase()
          : undefined,
        roblox_asset_id: data.roblox_asset_id
          ? data.roblox_asset_id.trim()
          : undefined,
        asset_type: data.asset_type,
        thumbnail_url: finalThumb,
        image_front_url: finalFront,
        image_back_url:
          data.image_back_url !== undefined
            ? data.image_back_url
              ? data.image_back_url.trim()
              : null
            : undefined,
        image_left_url:
          data.image_left_url !== undefined
            ? data.image_left_url
              ? data.image_left_url.trim()
              : null
            : undefined,
        image_right_url:
          data.image_right_url !== undefined
            ? data.image_right_url
              ? data.image_right_url.trim()
              : null
            : undefined,
        preview_images:
          data.preview_images !== undefined
            ? data.preview_images
              ? typeof data.preview_images === 'string'
                ? data.preview_images
                : JSON.stringify(data.preview_images)
              : null
            : undefined,
        preview_videos:
          data.preview_videos === undefined
            ? undefined
            : data.preview_videos?.length
              ? JSON.stringify(data.preview_videos)
              : null,
        model_3d_url:
          data.model_3d_url !== undefined
            ? data.model_3d_url
              ? data.model_3d_url.trim()
              : null
            : first3dFile
              ? first3dFile.url
              : undefined,
        model_3d_filename:
          data.model_3d_filename !== undefined
            ? data.model_3d_filename
              ? data.model_3d_filename.trim()
              : null
            : first3dFile
              ? first3dFile.filename
              : undefined,
        model_3d_format:
          data.model_3d_format !== undefined
            ? data.model_3d_format
              ? data.model_3d_format.trim().toLowerCase()
              : null
            : first3dFile
              ? first3dFile.format?.toLowerCase() || null
              : undefined,
        model_3d_filesize:
          data.model_3d_filesize !== undefined
            ? data.model_3d_filesize
            : first3dFile
              ? (first3dFile.filesize ?? null)
              : undefined,
        model_3d_files:
          data.model_3d_files !== undefined
            ? data.model_3d_files
              ? typeof data.model_3d_files === 'string'
                ? data.model_3d_files
                : JSON.stringify(data.model_3d_files)
              : null
            : undefined,
        status: data.status,
        tags: data.tags
          ? typeof data.tags === 'string'
            ? data.tags
            : JSON.stringify(data.tags)
          : undefined,
        category_id:
          data.category_id !== undefined
            ? data.category_id
              ? Number(data.category_id)
              : null
            : undefined,
        creator_id:
          data.creator_id !== undefined
            ? data.creator_id
              ? Number(data.creator_id)
              : null
            : undefined,
      },
    });

    return this.mapToProduct(product);
  }

  public async deleteProduct(id: number): Promise<IProductDeleteResult> {
    const product = await prisma.product.findUnique({
      where: { item_id: id },
    });

    if (!product) {
      throw new Error('Produto não encontrado');
    }

    // Verifica se possui pedidos vinculados (para manter integridade referencial)
    const ordersCount = await prisma.orderItem.count({
      where: { product_id: id },
    });

    if (ordersCount > 0) {
      // Se houver pedidos associados, arquiva o produto em vez de deletar fisicamente
      await prisma.product.update({
        where: { item_id: id, status: { not: 'reserved' } },
        data: { status: 'archived' },
      });

      return {
        deleted: true,
        archived: true,
        message:
          'Produto arquivado com sucesso (mantido no banco para preservar histórico de compras existentes).',
      };
    }

    // Se não tiver pedidos vinculados, realiza a exclusão física
    await prisma.product.delete({
      where: { item_id: id },
    });

    // Limpeza de arquivos locais em /uploads/ caso existam
    try {
      const filesToRemove: string[] = [];
      const checkAndAdd = (url?: string | null) => {
        const localPath = resolveUploadPath(url);
        if (localPath) filesToRemove.push(localPath);
      };

      checkAndAdd(product.thumbnail_url);
      checkAndAdd(product.image_front_url);
      checkAndAdd(product.image_back_url);
      checkAndAdd(product.image_left_url);
      checkAndAdd(product.image_right_url);
      checkAndAdd(product.model_3d_url);

      if (product.preview_images) {
        try {
          const previews = JSON.parse(product.preview_images);
          if (Array.isArray(previews)) {
            previews.forEach((pUrl: string) => checkAndAdd(pUrl));
          }
        } catch {
          /* JSON inválido: mantém o valor padrão */
        }
      }

      for (const fPath of filesToRemove) {
        if (fs.existsSync(fPath)) {
          fs.unlinkSync(fPath);
        }
      }
    } catch {
      // Falhas ao remover arquivos físicos são tratadas silenciosamente
    }

    return {
      deleted: true,
      archived: false,
      message: 'Produto excluído permanentemente com sucesso.',
    };
  }

  private mapToProduct(product: ProductRecord): IProduct {
    const parsedFiles = this.tryParseJson<IProduct3DFile[]>(
      product.model_3d_files,
    );
    let effective3dFiles = parsedFiles;
    if (
      (!effective3dFiles ||
        (Array.isArray(effective3dFiles) && effective3dFiles.length === 0)) &&
      product.model_3d_url
    ) {
      effective3dFiles = [
        {
          url: product.model_3d_url,
          filename: product.model_3d_filename || 'modelo_3d',
          format: product.model_3d_format || '3d',
          filesize: product.model_3d_filesize || undefined,
        },
      ];
    }

    return {
      item_id: product.item_id,
      creator_id: product.creator_id,
      category_id: product.category_id,
      title: product.title,
      description: product.description,
      price: Number(product.price),
      currency: product.currency,
      roblox_asset_id: product.roblox_asset_id,
      asset_type: product.asset_type as AssetType,
      thumbnail_url: product.thumbnail_url,

      // images
      image_front_url: product.image_front_url,
      image_back_url: product.image_back_url,
      image_left_url: product.image_left_url,
      image_right_url: product.image_right_url,
      preview_images: this.tryParseJson<string[]>(product.preview_images),
      preview_videos: this.tryParseJson<string[]>(product.preview_videos) as
        string[] | null,
      // 3d model
      model_3d_url: product.model_3d_url,
      model_3d_filename: product.model_3d_filename,
      model_3d_format: product.model_3d_format,
      model_3d_filesize: product.model_3d_filesize,
      model_3d_files: effective3dFiles,

      status: product.status as ProductStatus,
      tags: this.tryParseJson<string[]>(product.tags),
      created_at: product.created_at,
      updated_at: product.updated_at,
      creator: product.creator
        ? {
            user_id: product.creator.user_id,
            username: product.creator.username,
            avatar_url: product.creator.avatar_url,
            banner_url: product.creator.banner_url ?? null,
            bio: product.creator.bio ?? null,
            roblox_user_id: product.creator.roblox_user_id ?? null,
            roblox_profile_url: product.creator.roblox_profile_url ?? null,
            created_at: product.creator.created_at ?? null,
          }
        : null,
      category: product.category
        ? {
            category_id: product.category.category_id,
            parent_id: product.category.parent_id ?? null,
            parent: product.category.parent ?? null,
            created_by: product.category.created_by ?? null,
            name: product.category.name,
            slug: product.category.slug,
            asset_type: product.category.asset_type,
            description: product.category.description,
            icon_url: product.category.icon_url,
            status: product.category.status,
            created_at: product.category.created_at,
            updated_at: product.category.updated_at,
          }
        : null,
    };
  }

  /** Converte colunas JSON (texto) do banco; devolve o texto original se não for JSON válido. */
  private tryParseJson<T>(value?: string | null): T | string | null {
    if (!value) return null;
    try {
      return JSON.parse(value) as T;
    } catch {
      return value;
    }
  }
}
