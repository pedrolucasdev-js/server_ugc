import { App } from './app.js';

/** Tempo máximo para drenar requisições em andamento antes de forçar a saída. */
const SHUTDOWN_TIMEOUT_MS = 25_000;

async function bootstrap(): Promise<void> {
  const app = App.getInstance();
  const log = app.server.log;
  let shuttingDown = false;

  const shutdown = async (reason: string, exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info(`Recebido ${reason}. Encerrando servidor de forma segura...`);
    const timer = setTimeout(() => {
      log.error('Encerramento demorou demais; saindo à força.');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    timer.unref();
    try {
      await app.stop();
      process.exit(exitCode);
    } catch (err) {
      log.error({ err }, 'Erro ao encerrar servidor');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    log.error({ err: reason }, 'Promise rejeitada sem tratamento');
  });
  process.on('uncaughtException', (err) => {
    log.fatal({ err }, 'Exceção não tratada; reiniciando processo');
    void shutdown('uncaughtException', 1);
  });

  try {
    await app.start();
  } catch (error) {
    log.fatal({ err: error }, 'Falha fatal ao iniciar o servidor');
    process.exit(1);
  }
}

void bootstrap();
