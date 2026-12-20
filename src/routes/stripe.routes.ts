import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { StripeController } from '../controllers/stripe.controller.js';
import { StripeService } from '../services/stripe.service.js';
import { OrderRepository } from '../repositories/order.repository.js';
import {
  ICreateStripeCheckoutDTO,
  IRefundOrderDTO,
} from '../interfaces/order.interface.js';

const orderRepository = new OrderRepository();
const stripeService = new StripeService(orderRepository);
const stripeController = new StripeController(stripeService);

export const stripeRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  // Retorna a chave pública para o frontend
  fastify.get('/config', stripeController.getConfig);

  // Cria uma sessão de checkout no Stripe
  fastify.post<{ Body: ICreateStripeCheckoutDTO }>(
    '/create-checkout-session',
    { bodyLimit: 16384 },
    stripeController.createCheckoutSession,
  );

  // Valida a sessão paga e cria o pedido
  fastify.post<{ Body: { session_id: string } }>(
    '/verify-session',
    stripeController.verifySession,
  );

  // Processa reembolso
  fastify.post<{ Body: IRefundOrderDTO }>('/refund', stripeController.refund);

  // Stripe Connect: Onboarding e status de recebimento de criadores
  fastify.post(
    '/connect/account-session',
    stripeController.createConnectAccountSession,
  );
  fastify.post('/connect/account', stripeController.createConnectAccount);
  fastify.get('/connect/status', stripeController.getConnectAccountStatus);
  fastify.post('/connect/sync', stripeController.syncConnectAccount);
  fastify.post(
    '/connect/disconnect',
    stripeController.disconnectConnectAccount,
  );

  // Webhook da Stripe
  fastify.post('/webhook', stripeController.webhook);
};
