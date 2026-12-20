import { FastifyReply, FastifyRequest } from 'fastify';
import {
  ICategory,
  ICategoryActor,
  ICategoryQueryDTO,
  ICategoryService,
  ICreateCategoryDTO,
  IUpdateCategoryDTO,
} from '../interfaces/category.interface.js';
import { IApiResponse } from '../interfaces/http.interface.js';

export class CategoryController {
  constructor(
    private readonly categoryService: ICategoryService,
    private readonly getActor: (request: FastifyRequest) => ICategoryActor,
  ) {}

  public create = async (
    request: FastifyRequest<{ Body: ICreateCategoryDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const category = await this.categoryService.createCategory(
      request.body,
      this.getActor(request),
    );

    const response: IApiResponse<ICategory> = {
      success: true,
      message: category.parent_id
        ? 'Subcategoria criada com sucesso'
        : 'Categoria criada com sucesso',
      data: category,
      timestamp: new Date().toISOString(),
    };

    reply.status(201).send(response);
  };

  public list = async (
    request: FastifyRequest<{ Querystring: ICategoryQueryDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const categories = await this.categoryService.listCategories(request.query);

    const response: IApiResponse<ICategory[]> = {
      success: true,
      data: categories,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public getById = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const id = Number(request.params.id);
    const category = await this.categoryService.getCategoryById(id);

    const response: IApiResponse<ICategory> = {
      success: true,
      data: category,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public edit = async (
    request: FastifyRequest<{
      Params: { id: string };
      Body: IUpdateCategoryDTO;
    }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const id = Number(request.params.id);
    const category = await this.categoryService.updateCategory(
      id,
      request.body,
      this.getActor(request),
    );

    const response: IApiResponse<ICategory> = {
      success: true,
      message: 'Categoria atualizada com sucesso',
      data: category,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public delete = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const id = Number(request.params.id);
    await this.categoryService.deleteCategory(id, this.getActor(request));

    const response: IApiResponse<{ deleted: boolean }> = {
      success: true,
      message: 'Categoria excluída com sucesso',
      data: { deleted: true },
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };
}
