import { AppError } from '../errors/app-error.js';
import {
  IAuthResponseDTO,
  IAuthService,
  IJwtTokenPayload,
  ILoginRequestDTO,
  IRegisterRequestDTO,
} from '../interfaces/auth.interface.js';
import {
  IUser,
  IUserWithoutPassword,
  IUserRepository,
  IUpdateUserProfileDTO,
} from '../interfaces/user.interface.js';
import { HashUtil } from '../utils/hash.util.js';
import { decryptUserFields } from '../lib/field-encryption.js';
import { parseProfileUpdate } from './profile-validation.js';

/**
 * Monta a resposta pública do próprio usuário. Os dados bancários só são incluídos
 * (já descriptografados) quando a resposta vai para o dono da conta.
 */
function toUserResponse(
  source: IUser,
  includeFinancial = true,
): IUserWithoutPassword {
  const user = includeFinancial ? decryptUserFields(source) : source;
  return {
    user_id: user.user_id,
    username: user.username,
    email: user.email,
    avatar_url: user.avatar_url,
    roblox_user_id: user.roblox_user_id,
    role: user.role,
    masterrole: user.masterrole,
    status: user.status,
    bio: user.bio,
    banner_url: user.banner_url,
    stripe_account_id: user.stripe_account_id,
    stripe_account_status: user.stripe_account_status,
    roblox_profile_url: user.roblox_profile_url,
    created_at: user.created_at,
    updated_at: user.updated_at,
    ...(includeFinancial
      ? {
          pix_key: user.pix_key ?? null,
          bank_name: user.bank_name ?? null,
          bank_agency: user.bank_agency ?? null,
          bank_account: user.bank_account ?? null,
          bank_account_type: user.bank_account_type ?? null,
          bank_holder_name: user.bank_holder_name ?? null,
          bank_holder_document: user.bank_holder_document ?? null,
        }
      : {}),
  };
}

export class AuthService implements IAuthService {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly signToken: (payload: IJwtTokenPayload) => string,
    private readonly expiresIn: string = '1d',
  ) {}

  public async register(dto: IRegisterRequestDTO): Promise<IAuthResponseDTO> {
    if (
      dto.role !== undefined &&
      dto.role !== 'buyer' &&
      dto.role !== 'creator'
    ) {
      throw AppError.forbidden(
        'Este tipo de conta não está disponível para cadastro público.',
      );
    }
    const email = dto.email.trim().toLowerCase();
    const username = dto.username.trim();

    // Validação de username
    if (!username || username.length < 3 || username.length > 50) {
      throw AppError.badRequest('O username deve ter entre 3 e 50 caracteres.');
    }

    // Validação de formato de e-mail básico
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email) || email.length > 255) {
      throw AppError.badRequest(
        'O formato do e-mail é inválido ou excede 255 caracteres.',
      );
    }

    if (
      typeof dto.password !== 'string' ||
      dto.password.length < 8 ||
      Buffer.byteLength(dto.password, 'utf8') > 72
    ) {
      throw AppError.badRequest(
        'Use uma senha com pelo menos 8 caracteres e até 72 bytes.',
      );
    }

    if (dto.avatar_url && dto.avatar_url.length > 255) {
      throw AppError.badRequest(
        'O avatar_url não pode exceder 255 caracteres.',
      );
    }

    if (dto.roblox_user_id && dto.roblox_user_id.length > 50) {
      throw AppError.badRequest(
        'O roblox_user_id não pode exceder 50 caracteres.',
      );
    }

    // Verificar unicidade de e-mail
    const emailExists = await this.userRepository.findByEmail(email);
    if (emailExists) {
      throw AppError.conflict(
        'Já existe um usuário cadastrado com este e-mail.',
      );
    }

    // Verificar unicidade de username
    const usernameExists = await this.userRepository.findByUsername(username);
    if (usernameExists) {
      throw AppError.conflict('Este username já está em uso.');
    }

    // Hashear a senha
    const password_hash = await HashUtil.hash(dto.password);

    // Persistir o usuário de acordo com o esquema da tabela
    const createdUser = await this.userRepository.create({
      username,
      email,
      password_hash,
      avatar_url: dto.avatar_url ?? null,
      roblox_user_id: dto.roblox_user_id ?? null,
      role: dto.role || 'buyer',
      status: 'active',
    });

    const userWithoutPassword: IUserWithoutPassword =
      toUserResponse(createdUser);

    const token = this.signToken({
      sub: String(createdUser.user_id),
      user_id: createdUser.user_id,
      username: createdUser.username,
      email: createdUser.email,
      role: createdUser.role,
      masterrole: createdUser.masterrole,
    });

    return {
      user: userWithoutPassword,
      token,
      expiresIn: this.expiresIn,
    };
  }

  public async login(dto: ILoginRequestDTO): Promise<IAuthResponseDTO> {
    const loginIdentifier = (dto.email || dto.username || '')
      .trim()
      .toLowerCase();

    if (!loginIdentifier || !dto.password) {
      throw AppError.badRequest(
        'E-mail (ou username) e senha são obrigatórios.',
      );
    }

    // Busca por e-mail ou por username
    let user = await this.userRepository.findByEmail(loginIdentifier);
    if (!user) {
      user = await this.userRepository.findByUsername(loginIdentifier);
    }

    if (!user) {
      throw AppError.unauthorized('Credenciais inválidas.');
    }

    // Verificação do status do usuário (active, suspended, banned)
    if (user.status === 'suspended') {
      throw AppError.forbidden('Esta conta de usuário está suspensa.');
    }

    if (user.status === 'banned') {
      throw AppError.forbidden(
        'Esta conta de usuário foi banida permanentemente.',
      );
    }

    if (user.status !== 'active') {
      throw AppError.forbidden('Esta conta de usuário não se encontra ativa.');
    }

    const isPasswordValid = await HashUtil.compare(
      dto.password,
      user.password_hash,
    );
    if (!isPasswordValid) {
      throw AppError.unauthorized('Credenciais inválidas.');
    }

    const userWithoutPassword: IUserWithoutPassword = toUserResponse(user);

    const token = this.signToken({
      sub: String(user.user_id),
      user_id: user.user_id,
      username: user.username,
      email: user.email,
      role: user.role,
      masterrole: user.masterrole,
    });

    return {
      user: userWithoutPassword,
      token,
      expiresIn: this.expiresIn,
    };
  }

  public async getProfile(userId: number): Promise<IUserWithoutPassword> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw AppError.notFound('Usuário não encontrado.');
    }

    return toUserResponse(user);
  }

  public async updateProfile(
    userId: number,
    dto: IUpdateUserProfileDTO,
  ): Promise<IUserWithoutPassword> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw AppError.notFound('Usuário não encontrado.');
    }
    if (user.status !== 'active') throw AppError.forbidden();

    const data = parseProfileUpdate(dto);

    if (data.username && data.username !== user.username) {
      const existing = await this.userRepository.findByUsername(data.username);
      if (existing && existing.user_id !== userId) {
        throw AppError.conflict('Este username já está em uso.');
      }
    }

    const updated = await this.userRepository.updateProfile(userId, data);

    return toUserResponse(updated);
  }

  public async findAll(): Promise<IUserWithoutPassword[]> {
    const users = await this.userRepository.findAll();

    return users.map((user) => toUserResponse(user, false));
  }
}
