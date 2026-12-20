import type { FastifyRequest } from 'fastify';
import type { IJwtTokenPayload } from '../interfaces/auth.interface.js';

export function getAuthUser(request: FastifyRequest): IJwtTokenPayload | null {
  const bearer = /^Bearer (\S+)$/i.exec(
    request.headers.authorization ?? '',
  )?.[1];
  const cookie = /(?:^|;\s*)ugc_auth_token=([^;\s]+)/.exec(
    request.headers.cookie ?? '',
  )?.[1];
  const token = request.headers.authorization ? bearer : cookie;
  if (!token) return null;

  try {
    const claims = request.server.jwt.verify<IJwtTokenPayload>(token);
    const userId = Number(claims.user_id ?? claims.sub);
    if (
      !Number.isSafeInteger(userId) ||
      userId <= 0 ||
      userId > 2147483647 ||
      !['buyer', 'creator', 'admin'].includes(claims.role)
    )
      return null;
    return { ...claims, user_id: userId };
  } catch {
    return null;
  }
}
