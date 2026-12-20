import {
  IUserWithoutPassword,
  IUpdateUserProfileDTO,
  UserRole,
} from './user.interface.js';

export interface IRegisterRequestDTO {
  username: string;
  email: string;
  password: string;
  avatar_url?: string | null;
  roblox_user_id?: string | null;
  role?: UserRole;
  bio?: string | null;
  banner_url?: string | null;
  pix_key?: string | null;
  roblox_profile_url?: string | null;
}

export interface ILoginRequestDTO {
  email?: string;
  username?: string;
  password: string;
}

export interface IAuthResponseDTO {
  user: IUserWithoutPassword;
  token: string;
  expiresIn: string;
}

export interface IJwtTokenPayload {
  sub: string;
  user_id: number;
  username: string;
  email: string;
  role: UserRole;
  masterrole?: boolean;
}

export interface IAuthService {
  register(dto: IRegisterRequestDTO): Promise<IAuthResponseDTO>;
  login(dto: ILoginRequestDTO): Promise<IAuthResponseDTO>;
  getProfile(userId: number): Promise<IUserWithoutPassword>;
  updateProfile(
    userId: number,
    dto: IUpdateUserProfileDTO,
  ): Promise<IUserWithoutPassword>;
  findAll(): Promise<IUserWithoutPassword[]>;
}
