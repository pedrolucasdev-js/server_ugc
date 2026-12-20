import { ICategory } from './category.interface.js';

export type AssetType =
  'hat' | 'shirt' | 'pants' | 'accessory' | 'gear' | 'other' | string;

export const ASSET_TYPES: readonly string[] = [
  'hat',
  'shirt',
  'pants',
  'accessory',
  'gear',
  'other',
] as const;

export type ProductStatus =
  | 'draft'
  | 'pending_review'
  | 'published'
  | 'rejected'
  | 'archived'
  | 'reserved'
  | 'sold'
  | 'Rascunho'
  | 'Pendente'
  | 'Publicado'
  | 'Rejeitado'
  | 'Arquivado';

export const PRODUCT_STATUSES: readonly ProductStatus[] = [
  'draft',
  'pending_review',
  'published',
  'rejected',
  'archived',
  'reserved',
  'sold',
  'Rascunho',
  'Pendente',
  'Publicado',
  'Rejeitado',
  'Arquivado',
] as const;

export interface IProduct3DFile {
  url: string;
  filename: string;
  stored_filename?: string;
  format?: string;
  filesize?: number;
}

export interface IProduct {
  item_id: number;
  creator_id?: number | null;
  category_id?: number | null;
  title: string;
  description?: string | null;
  price: number;
  currency: string;
  roblox_asset_id?: string | null;
  asset_type: AssetType;
  thumbnail_url?: string | null;
  image_front_url?: string | null;
  image_back_url?: string | null;
  image_left_url?: string | null;
  image_right_url?: string | null;
  preview_images?: string[] | string | null;
  preview_videos?: string[] | null;
  model_3d_url?: string | null;
  model_3d_filename?: string | null;
  model_3d_format?: string | null;
  model_3d_filesize?: number | null;
  model_3d_files?: IProduct3DFile[] | string | null;
  status: ProductStatus;
  tags?: string[] | string | null;
  created_at: Date;
  updated_at: Date;
  creator?: {
    user_id: number;
    username: string;
    avatar_url?: string | null;
    banner_url?: string | null;
    bio?: string | null;
    roblox_user_id?: string | null;
    roblox_profile_url?: string | null;
    created_at?: Date | string | null;
  } | null;
  category?: ICategory | null;
}

export interface ICreateProductDTO {
  creator_id?: number | null;
  category_id?: number | null;
  title: string;
  description?: string | null;
  price: number;
  currency?: string;
  roblox_asset_id?: string | null;
  asset_type: AssetType;
  thumbnail_url?: string | null;
  image_front_url?: string | null;
  image_back_url?: string | null;
  image_left_url?: string | null;
  image_right_url?: string | null;
  preview_images?: string[] | string | null;
  preview_videos?: string[] | null;
  model_3d_url?: string | null;
  model_3d_filename?: string | null;
  model_3d_format?: string | null;
  model_3d_filesize?: number | null;
  model_3d_files?: IProduct3DFile[] | string | null;
  status?: ProductStatus;
  tags?: string[] | string | null;
}

export type IUpdateProductDTO = Partial<ICreateProductDTO>;

export interface IProductQueryDTO {
  category_id?: number;
  creator_id?: number;
  asset_type?: AssetType;
  status?: ProductStatus | 'all';
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  sortBy?:
    | 'newest'
    | 'oldest'
    | 'price_asc'
    | 'price_desc'
    | 'title_asc'
    | 'title_desc'
    | string;
  limit?: number;
  offset?: number;
}

export interface IProductResponseDTO {
  product: IProduct;
}

export interface IProductListResponseDTO {
  products: IProduct[];
  total: number;
  limit: number;
  offset: number;
}

export interface IProductDeleteResult {
  deleted: boolean;
  archived?: boolean;
  message?: string;
}

export interface IProductRepository {
  create(data: ICreateProductDTO): Promise<IProduct>;
  findAll(
    query?: IProductQueryDTO,
  ): Promise<{ products: IProduct[]; total: number }>;
  findById(id: number): Promise<IProduct | null>;
  updateProduct(id: number, data: IUpdateProductDTO): Promise<IProduct>;
  deleteProduct(id: number): Promise<IProductDeleteResult>;
}

export interface IProductService {
  createProduct(dto: ICreateProductDTO): Promise<IProduct>;
  listProducts(query?: IProductQueryDTO): Promise<IProductListResponseDTO>;
  getProductById(id: number): Promise<IProduct>;
  updateProduct(id: number, dto: IUpdateProductDTO): Promise<IProduct>;
  deleteProduct(id: number): Promise<IProductDeleteResult>;
}
