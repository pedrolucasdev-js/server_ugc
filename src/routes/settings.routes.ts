import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { SettingsController } from '../controllers/settings.controller.js';
import { settingsRepository } from '../repositories/settings.repository.js';

const settingsController = new SettingsController(settingsRepository);

export const settingsRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  fastify.get('/', settingsController.getSettings);
  fastify.get('/fee', settingsController.getPublicFee);
  fastify.post('/checkout-quote', settingsController.quoteCheckout);
  fastify.put<{ Body: { fee_amount_cents: number } }>(
    '/',
    settingsController.updateSettings,
  );
};
