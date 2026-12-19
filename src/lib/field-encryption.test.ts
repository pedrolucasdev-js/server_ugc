import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  decryptField,
  decryptUserFields,
  encryptField,
  encryptUserFields,
  isEncrypted,
} from './field-encryption.js';

const KEY = 'a'.repeat(64);

beforeEach(() => vi.stubEnv('DATA_ENCRYPTION_KEY', KEY));
afterEach(() => vi.unstubAllEnvs());

it('criptografa e recupera o valor original sem gravar texto aberto', () => {
  const encrypted = encryptField('123.456.789-09') as string;
  expect(isEncrypted(encrypted)).toBe(true);
  expect(encrypted).not.toContain('123');
  expect(decryptField(encrypted)).toBe('123.456.789-09');
});

it('gera cifras diferentes para o mesmo valor', () => {
  expect(encryptField('chave@pix.com')).not.toBe(encryptField('chave@pix.com'));
});

it('mantém null, converte vazio em null e não recriptografa valores já protegidos', () => {
  expect(encryptField(null)).toBeNull();
  expect(encryptField(undefined)).toBeUndefined();
  expect(encryptField('')).toBeNull();
  const once = encryptField('0001') as string;
  expect(encryptField(once)).toBe(once);
});

it('lê valores legados em texto aberto até a migração dos dados', () => {
  expect(decryptField('conta-legada')).toBe('conta-legada');
});

it('recusa salvar dados bancários sem a chave configurada', () => {
  vi.stubEnv('DATA_ENCRYPTION_KEY', '');
  expect(() => encryptField('12345')).toThrow(/DATA_ENCRYPTION_KEY/);
});

it('detecta adulteração ou chave errada', () => {
  const encrypted = encryptField('12345') as string;
  vi.stubEnv('DATA_ENCRYPTION_KEY', 'b'.repeat(64));
  expect(() => decryptField(encrypted)).toThrow();
});

it('protege só os campos sensíveis de um usuário', () => {
  const stored = encryptUserFields({
    username: 'joao',
    pix_key: 'pix',
    bank_account: '999',
    bank_account_type: 'corrente',
  });
  expect(stored.username).toBe('joao');
  expect(stored.bank_account_type).toBe('corrente');
  expect(isEncrypted(stored.pix_key)).toBe(true);
  expect(isEncrypted(stored.bank_account)).toBe(true);
  expect(decryptUserFields(stored)).toEqual({
    username: 'joao',
    pix_key: 'pix',
    bank_account: '999',
    bank_account_type: 'corrente',
  });
});
