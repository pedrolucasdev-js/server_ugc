import {
  resolveUploadPath,
  validateAttachmentOwnership,
} from '../services/product-attachments.js';
import fs from 'node:fs';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../errors/app-error.js';
import { IApiResponse } from '../interfaces/http.interface.js';
import {
  ICreateProductDTO,
  IProduct,
  IProductListResponseDTO,
  IProductQueryDTO,
  IProductService,
  IUpdateProductDTO,
} from '../interfaces/product.interface.js';
import { prisma } from '../lib/prisma.js';
import { getAuthUser } from '../utils/auth.util.js';

export class ProductController {
  constructor(private readonly productService: IProductService) {}

  public create = async (
    request: FastifyRequest<{ Body: ICreateProductDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const authUser = getAuthUser(request);
    if (!authUser)
      throw AppError.unauthorized(
        'Você precisa estar logado para cadastrar um produto.',
      );
    let creatorId = authUser?.user_id;

    // Se for admin e informar um creator_id no body, permite o override
    if (authUser?.role === 'admin' && request.body?.creator_id) {
      creatorId = Number(request.body.creator_id);
    }

    if (!creatorId) {
      throw AppError.unauthorized(
        'Você precisa estar logado para cadastrar um produto.',
      );
    }

    await validateAttachmentOwnership(request.body, authUser.user_id);
    const product = await this.productService.createProduct({
      ...request.body,
      creator_id: creatorId,
    });

    const response: IApiResponse<IProduct> = {
      success: true,
      message: 'Produto criado com sucesso',
      data: product,
      timestamp: new Date().toISOString(),
    };

    reply.status(201).send(response);
  };

  public list = async (
    request: FastifyRequest<{ Querystring: IProductQueryDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    await this.sendProductList(
      { ...request.query, status: 'published' },
      reply,
    );
  };

  public listMine = async (
    request: FastifyRequest<{ Querystring: IProductQueryDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const user = getAuthUser(request);
    if (!user || !Number.isSafeInteger(user.user_id) || user.user_id <= 0) {
      throw AppError.unauthorized('Entre para consultar seu estoque.');
    }

    reply.header('Cache-Control', 'private, no-store');
    await this.sendProductList(
      { ...request.query, creator_id: user.user_id },
      reply,
    );
  };

  private async sendProductList(
    query: IProductQueryDTO,
    reply: FastifyReply,
  ): Promise<void> {
    const listResult = await this.productService.listProducts(query);

    const response: IApiResponse<IProductListResponseDTO> = {
      success: true,
      data: listResult,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  }

  public getById = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const id = Number(request.params.id);
    const product = await this.productService.getProductById(id);

    const response: IApiResponse<IProduct> = {
      success: true,
      data: product,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public getMineById = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const user = getAuthUser(request);
    if (!user || !Number.isSafeInteger(user.user_id) || user.user_id <= 0) {
      throw AppError.unauthorized('Entre para consultar seus produtos.');
    }

    const product = await this.productService.getProductById(
      Number(request.params.id),
    );
    if (product.creator_id !== user.user_id)
      throw AppError.notFound('Produto não encontrado.');

    reply.header('Cache-Control', 'private, no-store').send({
      success: true,
      data: product,
      timestamp: new Date().toISOString(),
    } satisfies IApiResponse<IProduct>);
  };

  public edit = async (
    request: FastifyRequest<{
      Params: { id: string };
      Body: IUpdateProductDTO;
    }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const id = Number(request.params.id);
    const authUser = getAuthUser(request);

    if (!authUser) throw AppError.unauthorized('Entre para editar o produto.');
    const existing = await this.productService.getProductById(id);
    if (authUser.role !== 'admin' && existing.creator_id !== authUser.user_id) {
      throw AppError.forbidden(
        'Você não possui permissão para editar este produto.',
      );
    }

    const updateData = { ...request.body };
    // Impede alterar o creator_id a menos que seja admin
    if (
      authUser &&
      authUser.role !== 'admin' &&
      updateData.creator_id !== undefined
    ) {
      delete updateData.creator_id;
    }

    await validateAttachmentOwnership(updateData, authUser.user_id, existing);
    const product = await this.productService.updateProduct(id, updateData);

    const response: IApiResponse<IProduct> = {
      success: true,
      message: 'Produto editado com sucesso',
      data: product,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  public delete = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const id = Number(request.params.id);
    if (!id || isNaN(id) || id <= 0) {
      throw AppError.badRequest('ID do produto inválido');
    }

    const authUser = getAuthUser(request);
    if (!authUser) throw AppError.unauthorized('Entre para excluir o produto.');
    const existing = await this.productService.getProductById(id);

    if (authUser.role !== 'admin' && existing.creator_id !== authUser.user_id) {
      throw AppError.forbidden(
        'Você não possui permissão para excluir este produto.',
      );
    }

    const result = await this.productService.deleteProduct(id);

    const response: IApiResponse<{ deleted: boolean; archived?: boolean }> = {
      success: true,
      message: result.message || 'Produto excluído com sucesso',
      data: { deleted: true, archived: result.archived ?? false },
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  /**
   * Download do Modelo 3D ou Pacote de Arquivos 3D do Produto
   * Regra de funcionamento:
   * 1. Se o produto for pago, verifica se o usuário autenticado comprou (pedido 'completed'), é o criador ou admin.
   * 2. Se for especificado um arquivo específico (?fileIndex ou ?filename), baixa aquele arquivo individual.
   * 3. Se não for especificado arquivo:
   *    - Se o produto tiver 1 arquivo: baixa o arquivo diretamente com o nome original.
   *    - Se o produto tiver múltiplos arquivos: empacota a pasta/arquivos dinamicamente em formato .ZIP para download completo.
   */
  public download3d = async (
    request: FastifyRequest<{
      Params: { id: string };
      Querystring: { fileIndex?: string; filename?: string };
    }>,
    reply: FastifyReply,
  ): Promise<FastifyReply> => {
    const id = Number(request.params.id);
    const product = await this.productService.getProductById(id);

    const authUser = getAuthUser(request);
    const canManage = Boolean(
      authUser &&
      (authUser.role === 'admin' || authUser.user_id === product.creator_id),
    );
    let purchase: { order_item_id: number; order_id: number } | null = null;
    if (
      !canManage &&
      (Number(product.price) > 0 || product.status !== 'published')
    ) {
      if (!authUser)
        throw AppError.unauthorized(
          'Entre na sua conta para baixar este produto.',
        );
      purchase = await prisma.orderItem.findFirst({
        where: {
          product_id: id,
          order: {
            buyer_id: authUser.user_id,
            status: 'completed',
            OR: [
              { total_price: 0 },
              { asaas_checkout_id: { not: null } },
              { stripe_session_id: { not: null } },
              { stripe_payment_intent_id: { not: null } },
            ],
          },
        },
        orderBy: { order_item_id: 'desc' },
        select: { order_item_id: true, order_id: true },
      });
      if (!purchase)
        throw AppError.forbidden(
          'O download exige um pagamento confirmado e sem estorno.',
        );
    }

    // Coleta dos arquivos 3D associados ao produto
    let files: Array<{
      url: string;
      filename: string;
      format?: string;
      filesize?: number;
    }> = [];

    if (product.model_3d_files) {
      if (typeof product.model_3d_files === 'string') {
        try {
          const parsed = JSON.parse(product.model_3d_files);
          if (Array.isArray(parsed)) files = parsed;
        } catch {
          /* JSON inválido: mantém o valor padrão */
        }
      } else if (Array.isArray(product.model_3d_files)) {
        files = product.model_3d_files as typeof files;
      }
    }

    if (files.length === 0 && product.model_3d_url) {
      files.push({
        url: product.model_3d_url,
        filename:
          product.model_3d_filename ||
          `${product.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.rbxm`,
        format: product.model_3d_format || 'rbxm',
        filesize: product.model_3d_filesize || undefined,
      });
    }

    if (files.length === 0) {
      throw AppError.notFound(
        'Este produto não possui arquivos 3D cadastrados para download.',
      );
    }

    const { fileIndex, filename } = request.query;

    let selected = files;
    if (fileIndex !== undefined || filename !== undefined) {
      const file =
        fileIndex !== undefined
          ? /^\d+$/.test(fileIndex)
            ? files[Number(fileIndex)]
            : undefined
          : files.find((item) => item.filename === filename);
      if (!file)
        throw AppError.notFound('Arquivo não encontrado neste produto.');
      selected = [file];
    }

    const deliverables = await Promise.all(
      selected.map(async (file) => {
        const local = resolveUploadPath(file.url);
        const stat =
          local && file.url.startsWith('/uploads/models/')
            ? await fs.promises.stat(local).catch(() => null)
            : null;
        if (!local || !stat?.isFile())
          throw AppError.notFound(
            'Um dos arquivos entregáveis não está disponível no servidor.',
          );
        return {
          local,
          size: stat.size,
          name: file.filename?.split(/[\\/]/).pop() || path.basename(local),
        };
      }),
    );

    if (purchase) {
      const purchaseId = purchase.order_item_id;
      const orderId = purchase.order_id;
      await prisma.$transaction(async (tx) => {
        const now = new Date();
        const update = await tx.order.updateMany({
          where: { order_id: orderId, status: 'completed' },
          data: { downloaded_at: now },
        });
        if (!update.count)
          throw AppError.forbidden(
            'O pagamento deste pedido não está mais confirmado.',
          );
        await tx.orderItem.update({
          where: { order_item_id: purchaseId },
          data: { downloaded_at: now },
        });
      });
    }

    reply.header('Cache-Control', 'private, no-store');
    reply.header('X-Content-Type-Options', 'nosniff');
    const [file] = deliverables;
    if (deliverables.length === 1 && file) {
      reply.header(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(file.name)}"`,
      );
      reply.header('Content-Length', file.size);
      return reply
        .type('application/octet-stream')
        .send(fs.createReadStream(file.local));
    }

    const safeTitle = product.title.replace(/[^a-zA-Z0-9_-]/g, '_');
    reply.type('application/zip');
    reply.header(
      'Content-Disposition',
      `attachment; filename="${safeTitle}_Pacote_3D.zip"`,
    );
    const archive = new ZipArchive({ zlib: { level: 6 } });
    for (const file of deliverables)
      archive.file(file.local, { name: file.name });
    reply.send(archive);
    void archive.finalize().catch((error) => archive.destroy(error));
    return reply;
  };
}
