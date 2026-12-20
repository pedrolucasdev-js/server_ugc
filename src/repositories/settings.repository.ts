import { AppError } from '../errors/app-error.js';
import { prisma } from '../lib/prisma.js';

const DEFAULT_FEE_KEY = 'default_fee';
const settingsFields = {
  id: true,
  setting_key: true,
  fee_amount_cents: true,
  is_active: true,
  description: true,
  updated_by_user_id: true,
  created_at: true,
  updated_at: true,
} as const;

export class SettingsRepository {
  public async getSettings() {
    const settings = await prisma.platformSetting.findUnique({
      where: { setting_key: DEFAULT_FEE_KEY },
      select: settingsFields,
    });
    if (!settings)
      throw new AppError(
        'A configuração de taxa da plataforma está indisponível.',
        503,
      );
    return settings;
  }

  public async getFixedFeeCents() {
    const settings = await this.getSettings();
    return settings.is_active ? settings.fee_amount_cents : 0;
  }

  public updateSettings(feeAmountCents: number, userId: number) {
    return prisma.platformSetting.update({
      where: { setting_key: DEFAULT_FEE_KEY },
      data: {
        fee_amount_cents: feeAmountCents,
        is_active: true,
        updated_by_user_id: userId,
      },
      select: settingsFields,
    });
  }
}

export const settingsRepository = new SettingsRepository();
