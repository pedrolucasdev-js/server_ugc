import bcrypt from 'bcryptjs';

export class HashUtil {
  private static readonly SALT_ROUNDS = 10;

  public static async hash(payload: string): Promise<string> {
    return bcrypt.hash(payload, this.SALT_ROUNDS);
  }

  public static async compare(
    payload: string,
    hashed: string,
  ): Promise<boolean> {
    return bcrypt.compare(payload, hashed);
  }
}
