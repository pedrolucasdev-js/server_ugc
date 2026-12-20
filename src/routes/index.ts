import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { authRoutes } from './auth.routes.js';
import { categoryRoutes } from './category.routes.js';
import { productRoutes } from './product.routes.js';
import { uploadRoutes } from './upload.routes.js';
import { orderRoutes, notificationRoutes } from './order.routes.js';
import { stripeRoutes } from './stripe.routes.js';
import { asaasRoutes } from './asaas.routes.js';
import { heroRoutes } from './hero.routes.js';
import { customOrderRoutes } from './custom-order.routes.js';
import { chatRoutes } from './chat.routes.js';
import { partnershipRoutes } from './partnership.routes.js';
import { settingsRoutes } from './settings.routes.js';
import { followRoutes } from './follow.routes.js';
import { couponRoutes } from './coupon.routes.js';

export const appRoutes: FastifyPluginAsync = async (
  fastify: FastifyInstance,
): Promise<void> => {
  // Rota 1: Autenticação (Login e Registro)
  await fastify.register(authRoutes, { prefix: '/auth' });

  // Rota 2: Produtos (Listagem, Cadastro e Consulta)
  await fastify.register(productRoutes, { prefix: '/products' });

  // Rota 3: Categorias (Tabela de Categorias e Taxonomia)
  await fastify.register(categoryRoutes, { prefix: '/categories' });

  // Rota 4: Uploads de Imagens e Modelos 3D (Roblox .rbxm, .obj, .fbx, etc.)
  await fastify.register(uploadRoutes, { prefix: '/upload' });

  // Rota 5: Pedidos (Checkout e Histórico de Compras por Usuário)
  await fastify.register(orderRoutes, { prefix: '/orders' });

  // Rota 6: Notificações de Vendas para Criadores/Vendedores
  await fastify.register(notificationRoutes, { prefix: '/notifications' });

  // Rota 7: Pagamentos e Reembolsos via Stripe
  await fastify.register(stripeRoutes, { prefix: '/stripe' });
  await fastify.register(asaasRoutes, { prefix: '/asaas' });

  // Rota 8: Configurações da Hero Page da Loja (Visualização pública e Edição Master)
  await fastify.register(heroRoutes, { prefix: '/hero' });

  // Rota 9: Pedidos Personalizados & Chat de Encomendas UGC
  await fastify.register(customOrderRoutes, { prefix: '/custom-orders' });

  // Rota 10: Chat em Tempo Real & Mensageria Direta (Estilo WhatsApp)
  await fastify.register(chatRoutes, { prefix: '/chat' });

  // Rota 11: Configurações Gerais da Plataforma & Taxas (Exclusivo Master)
  await fastify.register(settingsRoutes, { prefix: '/settings' });
  await fastify.register(partnershipRoutes, { prefix: '/partnerships' });

  // Rota 12: Seguir vendedor com aprovação (libera o chat)
  await fastify.register(followRoutes, { prefix: '/follows' });

  // Rota 13: Cupons de desconto (gestão exclusiva do Master)
  await fastify.register(couponRoutes, { prefix: '/coupons' });
};
