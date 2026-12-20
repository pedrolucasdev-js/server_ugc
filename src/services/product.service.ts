import { validateProductAttachments } from './product-attachments.js';
import { AppError } from '../errors/app-error.js';
import {
  ICreateProductDTO,
  IProduct,
  IProductDeleteResult,
  IProductListResponseDTO,
  IProductQueryDTO,
  IProductRepository,
  IProductService,
  IUpdateProductDTO,
  ProductStatus,
} from '../interfaces/product.interface.js';

const MAX_PAGE_SIZE = 100;

const STATUS_NORMALIZATION: Record<string, string> = {
  Rascunho: 'draft',
  Pendente: 'pending_review',
  Publicado: 'published',
  Rejeitado: 'rejected',
  Arquivado: 'archived',
  draft: 'draft',
  pending_review: 'pending_review',
  published: 'published',
  rejected: 'rejected',
  archived: 'archived',
};

export class ProductService implements IProductService {
  constructor(private readonly productRepository: IProductRepository) {}

  public async updateProduct(
    id: number,
    dto: IUpdateProductDTO,
  ): Promise<IProduct> {
    const existing = await this.productRepository.findById(id);
    if (!existing) {
      throw AppError.notFound(`Produto com id '${id}' não encontrado.`);
    }
    if (existing.status === 'reserved')
      throw AppError.conflict(
        'O item está reservado para um pagamento em andamento.',
      );
    if (dto.status === 'reserved')
      throw AppError.badRequest('O checkout controla a reserva dos itens.');

    if (dto.title !== undefined) {
      if (!dto.title || dto.title.trim().length < 2) {
        throw AppError.badRequest(
          'O título do produto deve ter no mínimo 2 caracteres.',
        );
      }
      if (dto.title.trim().length > 150) {
        throw AppError.badRequest(
          'O título do produto deve ter no máximo 150 caracteres.',
        );
      }
    }

    if (dto.price !== undefined) {
      if (typeof dto.price !== 'number' || dto.price <= 0) {
        throw AppError.badRequest(
          'O preço do produto deve ser maior que zero.',
        );
      }
    }

    if (dto.currency !== undefined && dto.currency.trim().length !== 3) {
      throw AppError.badRequest(
        'A moeda (currency) deve ter exatamente 3 caracteres (ex: BRL, USD).',
      );
    }

    let normalizedStatus: ProductStatus | undefined = dto.status;
    if (dto.status !== undefined) {
      normalizedStatus = (STATUS_NORMALIZATION[dto.status] ||
        dto.status) as ProductStatus;
    }

    await validateProductAttachments(
      { ...existing, ...dto },
      (normalizedStatus ?? existing.status) === 'draft',
    );

    return this.productRepository.updateProduct(id, {
      ...dto,
      status: normalizedStatus,
    });
  }

  public async deleteProduct(id: number): Promise<IProductDeleteResult> {
    const existing = await this.productRepository.findById(id);
    if (!existing) {
      throw AppError.notFound(`Produto com id '${id}' não encontrado.`);
    }

    if (existing.status === 'reserved')
      throw AppError.conflict(
        'O item está reservado para um pagamento em andamento.',
      );
    return this.productRepository.deleteProduct(id);
  }

  public async createProduct(dto: ICreateProductDTO): Promise<IProduct> {
    if (dto.status === 'reserved' || dto.status === 'sold')
      throw AppError.badRequest('Selecione a visibilidade inicial do item.');
    if (!dto.title || dto.title.trim().length < 2) {
      throw AppError.badRequest(
        'O título do produto deve ter no mínimo 2 caracteres.',
      );
    }

    if (dto.title.trim().length > 150) {
      throw AppError.badRequest(
        'O título do produto deve ter no máximo 150 caracteres.',
      );
    }

    if (typeof dto.price !== 'number' || dto.price <= 0) {
      throw AppError.badRequest('O preço do produto deve ser maior que zero.');
    }

    if (dto.currency && dto.currency.trim().length !== 3) {
      throw AppError.badRequest(
        'A moeda (currency) deve ter exatamente 3 caracteres (ex: BRL, USD).',
      );
    }

    if (!dto.asset_type) {
      throw AppError.badRequest('O tipo de ativo (asset_type) é obrigatório.');
    }

    if (
      !dto.creator_id ||
      isNaN(Number(dto.creator_id)) ||
      Number(dto.creator_id) <= 0
    ) {
      throw AppError.badRequest('O ID do criador (creator_id) é obrigatório.');
    }

    let normalizedStatus: ProductStatus = 'draft';
    if (dto.status) {
      normalizedStatus = (STATUS_NORMALIZATION[dto.status] ||
        dto.status) as ProductStatus;
    }

    await validateProductAttachments(dto, normalizedStatus === 'draft');

    return this.productRepository.create({
      ...dto,
      creator_id: Number(dto.creator_id),
      status: normalizedStatus,
    });
  }

  public async listProducts(
    query?: IProductQueryDTO,
  ): Promise<IProductListResponseDTO> {
    // Teto de itens por página: evita consultas gigantes (?limit=1000000) que derrubariam o banco.
    const limit =
      query?.limit && query.limit > 0
        ? Math.min(Number(query.limit), MAX_PAGE_SIZE)
        : 20;
    const offset =
      query?.offset && query.offset >= 0 ? Number(query.offset) : 0;

    const normalizedQuery = { ...query };
    if (normalizedQuery.status) {
      normalizedQuery.status = (STATUS_NORMALIZATION[normalizedQuery.status] ||
        normalizedQuery.status) as ProductStatus | 'all';
    }

    const result = await this.productRepository.findAll({
      ...normalizedQuery,
      limit,
      offset,
    });

    return {
      products: result.products,
      total: result.total,
      limit,
      offset,
    };
  }

  public async getProductById(id: number): Promise<IProduct> {
    if (!id || isNaN(id) || id <= 0) {
      throw AppError.badRequest(
        'O ID do produto deve ser um número inteiro válido.',
      );
    }

    const product = await this.productRepository.findById(id);
    if (!product) {
      throw AppError.notFound(`Produto com id '${id}' não encontrado.`);
    }

    return product;
  }
}
