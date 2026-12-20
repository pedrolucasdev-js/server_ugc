import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

function readEnv(filename) {
  return existsSync(filename) ? parseEnv(readFileSync(filename, 'utf8')) : {};
}

function stop(message) {
  console.error(message);
  process.exit(1);
}

const base = readEnv('.env');
const sandbox = readEnv('.env.sandbox');
const key = sandbox.ASAAS_SANDBOX_API_KEY?.trim();
if (!key) stop('Preencha ASAAS_SANDBOX_API_KEY no arquivo .env.sandbox.');
const matchesDefaultKey =
  key === base.ASAAS_API_KEY?.trim() ||
  key === process.env.ASAAS_API_KEY?.trim();
if (
  key.startsWith('$aact_prod_') ||
  (matchesDefaultKey && !key.startsWith('$aact_hmlg_'))
) {
  stop('Use uma chave própria do Asaas Sandbox em .env.sandbox.');
}

if (process.argv.includes('--check')) {
  try {
    const response = await fetch(
      'https://api-sandbox.asaas.com/v3/myAccount/status',
      {
        headers: {
          access_token: key,
          'User-Agent': 'StoreMarketplace/1.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
      },
    );
    await response.body?.cancel();
    if (!response.ok)
      stop(
        `O Asaas Sandbox retornou HTTP ${response.status} ao consultar a conta.`,
      );
    console.log('Conexão autenticada com o Asaas Sandbox confirmada.');
  } catch {
    stop(
      'Não foi possível conectar ao Asaas Sandbox. Verifique a conexão de rede.',
    );
  }
} else {
  const database =
    sandbox.DATABASE_URL?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    base.DATABASE_URL?.trim();
  if (!database) stop('Configure DATABASE_URL no .env ou em .env.sandbox.');
  const webhook = URL.parse(sandbox.ASAAS_WEBHOOK_URL?.trim() || '');
  if (
    webhook?.protocol !== 'https:' ||
    webhook.pathname !== '/api/asaas/webhook' ||
    webhook.href === URL.parse(base.ASAAS_WEBHOOK_URL?.trim() || '')?.href ||
    !sandbox.ASAAS_WEBHOOK_TOKEN?.trim() ||
    sandbox.ASAAS_WEBHOOK_TOKEN === base.ASAAS_WEBHOOK_TOKEN
  ) {
    stop(
      'Configure a URL HTTPS e o token do webhook de sandbox em .env.sandbox.',
    );
  }
  const checkoutUrl =
    sandbox.ASAAS_CHECKOUT_CLIENT_URL?.trim() ||
    process.env.ASAAS_CHECKOUT_CLIENT_URL?.trim() ||
    base.ASAAS_CHECKOUT_CLIENT_URL?.trim();
  if (URL.parse(checkoutUrl || '')?.protocol !== 'https:') {
    stop('Configure ASAAS_CHECKOUT_CLIENT_URL com a URL HTTPS da loja.');
  }
  if (!/^[a-f\d]{64}$/i.test(sandbox.ASAAS_SUBACCOUNT_ENCRYPTION_KEY ?? '')) {
    stop(
      'Configure ASAAS_SUBACCOUNT_ENCRYPTION_KEY em .env.sandbox com 64 caracteres hexadecimais.',
    );
  }

  const child = spawn(
    process.execPath,
    [resolve('node_modules/tsx/dist/cli.mjs'), 'watch', 'src/server.ts'],
    {
      env: {
        ...base,
        ...process.env,
        ...sandbox,
        DATABASE_URL: database,
        ASAAS_CHECKOUT_CLIENT_URL: checkoutUrl,
        ASAAS_ENV: 'sandbox',
        ASAAS_API_KEY: '',
        ASAAS_SANDBOX_API_KEY: key,
      },
      stdio: 'inherit',
    },
  );
  child.on('error', () =>
    stop('Não foi possível iniciar a API em modo sandbox.'),
  );
  child.on('exit', (code) => {
    process.exitCode = code ?? 1;
  });
}
