import { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../errors/app-error.js';
import {
  IStoreHero,
  IUpdateStoreHeroDTO,
} from '../interfaces/hero.interface.js';
import { IApiResponse } from '../interfaces/http.interface.js';
import { prisma } from '../lib/prisma.js';
import { HeroService } from '../services/hero.service.js';
import { getAuthUser } from '../utils/auth.util.js';

export class HeroController {
  constructor(private readonly heroService: HeroService) {}

  /**
   * Retorna a configuração pública da Hero Page para a loja
   */
  public getHero = async (
    _request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const hero = await this.heroService.getHero();

    const response: IApiResponse<IStoreHero> = {
      success: true,
      data: hero,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };

  /**
   * Salva a configuração completa da Hero Page (Requer permissão de Master User / masterrole)
   */
  public updateHero = async (
    request: FastifyRequest<{ Body: IUpdateStoreHeroDTO }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const authUser = getAuthUser(request);

    if (!authUser?.user_id) {
      throw AppError.unauthorized(
        'Você precisa estar autenticado para acessar este recurso.',
      );
    }

    // Consulta de verificação de permissão direta no banco para máxima segurança
    const dbUser = await prisma.user.findUnique({
      where: { user_id: authUser.user_id },
      select: { user_id: true, role: true, masterrole: true, status: true },
    });

    if (!dbUser || dbUser.status !== 'active') {
      throw AppError.forbidden(
        'Sua conta não possui permissão ativa para executar esta ação.',
      );
    }

    const isMaster = Boolean(dbUser.masterrole) || dbUser.role === 'admin';
    if (!isMaster) {
      throw AppError.forbidden(
        'Acesso restrito: Apenas usuários com privilégio Master (masterrole ativo) podem editar a Hero Page da loja.',
      );
    }

    const body = request.body || {};
    const updatedHero = await this.heroService.updateHero(body);

    const response: IApiResponse<IStoreHero> = {
      success: true,
      message: 'Hero page da loja atualizada com sucesso!',
      data: updatedHero,
      timestamp: new Date().toISOString(),
    };

    reply.status(200).send(response);
  };
}
