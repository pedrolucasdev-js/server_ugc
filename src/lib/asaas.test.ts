import { afterEach, expect, it, vi } from 'vitest';
import { getAsaasApiKey } from './asaas.js';

afterEach(() => vi.unstubAllEnvs());

it('rejeita a chave principal Sandbox ao iniciar um fluxo de produção', () => {
  vi.stubEnv('ASAAS_ENV', 'production');
  vi.stubEnv('ASAAS_API_KEY', '$aact_hmlg_fixture');
  expect(getAsaasApiKey).toThrow(/ASAAS_API_KEY.*produção/);
});

it('seleciona apenas a variável do ambiente ativo', () => {
  vi.stubEnv('ASAAS_API_KEY', '$aact_prod_fixture');
  vi.stubEnv('ASAAS_SANDBOX_API_KEY', '$aact_hmlg_fixture');

  vi.stubEnv('ASAAS_ENV', 'production');
  expect(getAsaasApiKey()).toBe('$aact_prod_fixture');

  vi.stubEnv('ASAAS_ENV', 'sandbox');
  expect(getAsaasApiKey()).toBe('$aact_hmlg_fixture');
});
