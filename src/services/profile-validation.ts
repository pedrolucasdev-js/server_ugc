import { z } from 'zod';
import { AppError } from '../errors/app-error.js';
import type { IUpdateUserProfileDTO } from '../interfaces/user.interface.js';

/** Texto opcional: string vazia vira null, espaços nas pontas são removidos. */
const optionalText = (max: number, label: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) =>
      typeof value === 'string' ? value.trim() || null : value,
    )
    .refine(
      (value) => value == null || value.length <= max,
      `${label} pode ter no máximo ${max} caracteres.`,
    );

/** URL pública de imagem: http(s) ou caminho do próprio servidor em /uploads/images/. */
const imageUrl = (label: string) =>
  optionalText(2048, label).refine(
    (value) =>
      value == null ||
      /^https?:\/\/[^\s]+$/i.test(value) ||
      /^\/?uploads\/images\/[^\s]+$/i.test(value),
    `${label} precisa ser um endereço http(s) ou uma imagem enviada pela plataforma.`,
  );

const httpUrl = (max: number, label: string) =>
  optionalText(max, label).refine(
    (value) => value == null || /^https?:\/\/[^\s]+$/i.test(value),
    `${label} precisa começar com http:// ou https://.`,
  );

const profileSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'O username deve ter entre 3 e 50 caracteres.')
    .max(50, 'O username deve ter entre 3 e 50 caracteres.')
    .optional(),
  avatar_url: imageUrl('A foto de perfil'),
  banner_url: imageUrl('O banner'),
  bio: optionalText(5000, 'A bio'),
  roblox_user_id: optionalText(50, 'O ID do Roblox'),
  roblox_profile_url: httpUrl(255, 'O link do perfil'),
  pix_key: optionalText(100, 'A chave Pix'),
  bank_name: optionalText(100, 'O nome do banco'),
  bank_agency: optionalText(30, 'A agência'),
  bank_account: optionalText(50, 'A conta'),
  bank_account_type: z
    .union([z.enum(['corrente', 'poupanca']), z.null()])
    .optional(),
  bank_holder_name: optionalText(150, 'O nome do titular'),
  bank_holder_document: optionalText(30, 'O documento do titular')
    .transform((value) =>
      value == null ? value : value.replace(/[.\-/\s]/g, ''),
    )
    .refine(
      (value) => value == null || /^(?:\d{11}|\d{14})$/.test(value),
      'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.',
    ),
});

/**
 * Valida e normaliza a atualização de perfil. Campos não previstos (como masterrole,
 * role, status ou stripe_account_id) são descartados e nunca chegam ao banco.
 */
export function parseProfileUpdate(input: unknown): IUpdateUserProfileDTO {
  const result = profileSchema.safeParse(input ?? {});
  if (!result.success) {
    throw AppError.badRequest(
      result.error.issues[0]?.message ?? 'Dados de perfil inválidos.',
    );
  }
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(result.data)) {
    if (value !== undefined) data[key] = value;
  }
  return data as IUpdateUserProfileDTO;
}
