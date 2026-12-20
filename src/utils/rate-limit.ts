import { AppError } from '../errors/app-error.js';

/**
 * Limite simples em memória (por processo) de ações por usuário numa janela de tempo.
 * Suficiente para uma instância da API; com várias instâncias, troque por Redis.
 */
export function createRateLimiter(
  maxHits: number,
  windowMs: number,
  message: string,
) {
  const hits = new Map<string, number[]>();

  return function hit(key: string | number, now = Date.now()) {
    const id = String(key);
    const recent = (hits.get(id) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= maxHits) {
      hits.set(id, recent);
      throw new AppError(message, 429);
    }
    recent.push(now);
    hits.set(id, recent);

    // Limpeza ocasional para não crescer sem limite.
    if (hits.size > 10_000) {
      for (const [k, times] of hits) {
        if (!times.some((t) => now - t < windowMs)) hits.delete(k);
      }
    }
  };
}
