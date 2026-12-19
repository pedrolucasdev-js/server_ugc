import Stripe from 'stripe';
import { envConfig } from '../config/env.config.js';
import { AppError } from '../errors/app-error.js';

let client: Stripe | undefined;

export function getStripe(): Stripe {
  if (!envConfig.stripeSecretKey) {
    throw new AppError('O serviço de pagamento está indisponível.', 503);
  }

  client ??= new Stripe(envConfig.stripeSecretKey, {
    appInfo: { name: 'Digital Items Marketplace', version: '1.0.0' },
  });
  return client;
}
