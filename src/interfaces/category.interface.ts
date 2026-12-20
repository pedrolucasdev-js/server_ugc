export interface ICategoryRef {
  category_id: number;
  name: string;
  slug: string;
}

export interface ICategory {
  category_id: number;
  /** null = categoria principal (cadastrada pelo master); número = subcategoria. */
  parent_id: number | null;
  parent?: ICategoryRef | null;
  created_by: number | null;
  created_by_username?: string | null;
  name: string;
  slug: string;
  asset_type: string;
  description?: string | null;
  icon_url?: string | null;
  status: string;
  created_at: Date;
  updated_at: Date;
  products_count?: number;
  children_count?: number;
}

export interface ICreateCategoryDTO {
  name: string;
  slug?: string;
  /** Informe para criar uma subcategoria dentro de uma categoria principal. */
  parent_id?: number | null;
  asset_type?: string;
  description?: string | null;
  icon_url?: string | null;
  status?: string;
}

export type IUpdateCategoryDTO = Partial<ICreateCategoryDTO>;

export interface ICategoryQueryDTO {
  search?: string;
  asset_type?: string;
  status?: string;
  /** "root" lista só as categorias principais; um id lista as subcategorias dele. */
  parent_id?: string;
  created_by?: string;
}

/** Quem está fazendo a alteração. */
export interface ICategoryActor {
  user_id: number;
  isMaster: boolean;
}

export interface ICategoryCreateData {
  name: string;
  slug: string;
  parent_id: number | null;
  created_by: number | null;
  asset_type: string;
  description?: string | null;
  icon_url?: string | null;
  status?: string;
}

export interface ICategoryUpdateData {
  name?: string;
  slug?: string;
  asset_type?: string;
  description?: string | null;
  icon_url?: string | null;
  status?: string;
}

export interface ICategoryRepository {
  create(data: ICategoryCreateData): Promise<ICategory>;
  findAll(query?: ICategoryQueryDTO): Promise<ICategory[]>;
  findById(id: number): Promise<ICategory | null>;
  findBySlug(slug: string): Promise<ICategory | null>;
  findByName(parentId: number | null, name: string): Promise<ICategory | null>;
  countProductsFromOtherCreators(
    categoryId: number,
    creatorId: number,
  ): Promise<number>;
  update(id: number, data: ICategoryUpdateData): Promise<ICategory>;
  updateChildrenAssetType(parentId: number, assetType: string): Promise<void>;
  delete(id: number): Promise<boolean>;
}

export interface ICategoryService {
  createCategory(
    dto: ICreateCategoryDTO,
    actor: ICategoryActor,
  ): Promise<ICategory>;
  listCategories(query?: ICategoryQueryDTO): Promise<ICategory[]>;
  getCategoryById(id: number): Promise<ICategory>;
  updateCategory(
    id: number,
    dto: IUpdateCategoryDTO,
    actor: ICategoryActor,
  ): Promise<ICategory>;
  deleteCategory(id: number, actor: ICategoryActor): Promise<boolean>;
}
