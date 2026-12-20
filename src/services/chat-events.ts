import { PassThrough } from 'node:stream';
import { AppError } from '../errors/app-error.js';

const connections = new Map<number, Set<PassThrough>>();

export function openChatEvents(
  userId: number,
  expiresAt?: number,
): PassThrough {
  const streams = connections.get(userId) ?? new Set<PassThrough>();
  if (streams.size >= 8)
    throw new AppError('Limite de conexões do chat atingido.', 429);

  const stream = new PassThrough();
  streams.add(stream);
  connections.set(userId, streams);
  stream.write('data: ready\n\n');

  const heartbeat = setInterval(
    () => writeEvent(stream, ': heartbeat\n\n'),
    15_000,
  );
  const lifetime =
    expiresAt === undefined
      ? 55_000
      : Math.min(55_000, expiresAt * 1000 - Date.now());
  const timeout = setTimeout(() => stream.end(), Math.max(0, lifetime));
  stream.once('close', () => {
    clearInterval(heartbeat);
    clearTimeout(timeout);
    streams.delete(stream);
    if (streams.size === 0) connections.delete(userId);
  });
  return stream;
}

function writeEvent(stream: PassThrough, event: string) {
  if (!stream.writableEnded && !stream.write(event)) stream.destroy();
}

export function notifyChatChange(conversationId: string) {
  if (!/^\d+_\d+$/.test(conversationId)) return;
  for (const participant of conversationId.split('_')) {
    for (const stream of connections.get(Number(participant)) ?? []) {
      writeEvent(stream, `data: ${conversationId}\n\n`);
    }
  }
}
