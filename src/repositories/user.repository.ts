import {
  ICreateUserDTO,
  IUpdateUserProfileDTO,
  IUser,
  IUserRepository,
} from '../interfaces/user.interface.js';
import {
  decryptUserFields,
  encryptUserFields,
} from '../lib/field-encryption.js';
import { prisma } from '../lib/prisma.js';

export class UserRepository implements IUserRepository {
  public async findByEmail(email: string): Promise<IUser | null> {
    const user = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    return user ? (user as unknown as IUser) : null;
  }

  public async findByUsername(username: string): Promise<IUser | null> {
    // Sem diferenciar maiúsculas: "Pedro" e "pedro" são o mesmo username.
    const user = await prisma.user.findFirst({
      where: { username: { equals: username.trim(), mode: 'insensitive' } },
    });
    return user ? (user as unknown as IUser) : null;
  }

  public async findById(userId: number): Promise<IUser | null> {
    const user = await prisma.user.findUnique({
      where: { user_id: userId },
    });
    return user ? decryptUserFields(user as unknown as IUser) : null;
  }

  public async create(data: ICreateUserDTO): Promise<IUser> {
    const user = await prisma.user.create({
      data: {
        username: data.username.trim(),
        email: data.email.trim().toLowerCase(),
        password_hash: data.password_hash,
        avatar_url: data.avatar_url ?? null,
        roblox_user_id: data.roblox_user_id ?? null,
        role: data.role || 'buyer',
        masterrole: Boolean(data.masterrole),
        status: data.status || 'active',
      },
    });

    return user as unknown as IUser;
  }

  public async updateProfile(
    userId: number,
    data: IUpdateUserProfileDTO,
  ): Promise<IUser> {
    const updateData: Record<string, unknown> = {};
    if (data.username !== undefined) updateData.username = data.username.trim();
    if (data.avatar_url !== undefined) updateData.avatar_url = data.avatar_url;
    if (data.roblox_user_id !== undefined)
      updateData.roblox_user_id = data.roblox_user_id;
    if (data.bio !== undefined) updateData.bio = data.bio;
    if (data.banner_url !== undefined) updateData.banner_url = data.banner_url;
    if (data.pix_key !== undefined) updateData.pix_key = data.pix_key;
    if (data.bank_name !== undefined) updateData.bank_name = data.bank_name;
    if (data.bank_agency !== undefined)
      updateData.bank_agency = data.bank_agency;
    if (data.bank_account !== undefined)
      updateData.bank_account = data.bank_account;
    if (data.bank_account_type !== undefined)
      updateData.bank_account_type = data.bank_account_type;
    if (data.bank_holder_name !== undefined)
      updateData.bank_holder_name = data.bank_holder_name;
    if (data.bank_holder_document !== undefined)
      updateData.bank_holder_document = data.bank_holder_document;
    if (data.roblox_profile_url !== undefined)
      updateData.roblox_profile_url = data.roblox_profile_url;

    const user = await prisma.user.update({
      where: { user_id: userId },
      data: encryptUserFields(updateData),
    });

    return decryptUserFields(user as unknown as IUser);
  }

  public async findAll(): Promise<IUser[]> {
    // Listagem geral nunca carrega dados bancários ou a chave Pix.
    const users = await prisma.user.findMany({
      orderBy: { created_at: 'desc' },
      omit: {
        password_hash: true,
        pix_key: true,
        bank_name: true,
        bank_agency: true,
        bank_account: true,
        bank_holder_name: true,
        bank_holder_document: true,
      },
    });
    return users as unknown as IUser[];
  }
}
