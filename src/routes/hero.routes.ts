import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { HeroController } from '../controllers/hero.controller.js';
import { IUpdateStoreHeroDTO } from '../interfaces/hero.interface.js';
import { HeroRepository } from '../repositories/hero.repository.js';
import { HeroService } from '../services/hero.service.js';

const heroRepository = new HeroRepository();
const heroService = new HeroService(heroRepository);
const heroController = new HeroController(heroService);

export const heroRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  // Rota pública para visualização na loja
  fastify.get('/', heroController.getHero);

  // Rotas administrativas protegidas
  fastify.get('/admin', heroController.getHero);
  fastify.put<{ Body: IUpdateStoreHeroDTO }>(
    '/admin',
    heroController.updateHero,
  );
};
