export type UserRole = 'buyer' | 'creator' | 'admin';
export type UserStatus = 'active' | 'suspended' | 'banned';

export interface IUser {
  user_id: number;
  username: string;
  email: string;
  password_hash: string;
  avatar_url?: string | null;
  roblox_user_id?: string | null;
  role: UserRole;
  masterrole: boolean;
  created_at: Date;
  updated_at: Date;
  status: UserStatus;
  bio?: string | null;
  banner_url?: string | null;
  pix_key?: string | null;
  stripe_account_id?: string | null;
  stripe_account_status?: string | null;
  bank_name?: string | null;
  bank_agency?: string | null;
  bank_account?: string | null;
  bank_account_type?: string | null;
  bank_holder_name?: string | null;
  bank_holder_document?: string | null;
  roblox_profile_url?: string | null;
}

export interface IUserWithoutPassword {
  user_id: number;
  username: string;
  email: string;
  avatar_url?: string | null;
  roblox_user_id?: string | null;
  role: UserRole;
  masterrole: boolean;
  created_at: Date;
  updated_at: Date;
  status: UserStatus;
  bio?: string | null;
  banner_url?: string | null;
  pix_key?: string | null;
  stripe_account_id?: string | null;
  stripe_account_status?: string | null;
  bank_name?: string | null;
  bank_agency?: string | null;
  bank_account?: string | null;
  bank_account_type?: string | null;
  bank_holder_name?: string | null;
  bank_holder_document?: string | null;
  roblox_profile_url?: string | null;
}

export interface ICreateUserDTO {
  username: string;
  email: string;
  password_hash: string;
  avatar_url?: string | null;
  roblox_user_id?: string | null;
  role?: UserRole;
  masterrole?: boolean;
  status?: UserStatus;
  bio?: string | null;
  banner_url?: string | null;
  pix_key?: string | null;
  stripe_account_id?: string | null;
  stripe_account_status?: string | null;
  bank_name?: string | null;
  bank_agency?: string | null;
  bank_account?: string | null;
  bank_account_type?: string | null;
  bank_holder_name?: string | null;
  bank_holder_document?: string | null;
  roblox_profile_url?: string | null;
}

export interface IUpdateUserProfileDTO {
  username?: string;
  avatar_url?: string | null;
  roblox_user_id?: string | null;
  bio?: string | null;
  banner_url?: string | null;
  pix_key?: string | null;
  stripe_account_id?: string | null;
  stripe_account_status?: string | null;
  bank_name?: string | null;
  bank_agency?: string | null;
  bank_account?: string | null;
  bank_account_type?: string | null;
  bank_holder_name?: string | null;
  bank_holder_document?: string | null;
  roblox_profile_url?: string | null;
  masterrole?: boolean;
}

export interface IUserRepository {
  findByEmail(email: string): Promise<IUser | null>;
  findByUsername(username: string): Promise<IUser | null>;
  findById(userId: number): Promise<IUser | null>;
  create(data: ICreateUserDTO): Promise<IUser>;
  updateProfile(userId: number, data: IUpdateUserProfileDTO): Promise<IUser>;
  findAll(): Promise<IUser[]>;
}
