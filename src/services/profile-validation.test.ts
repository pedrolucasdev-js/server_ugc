import { expect, it } from 'vitest';
import { parseProfileUpdate } from './profile-validation.js';

it('descarta campos de permissão enviados pelo cliente', () => {
  const data = parseProfileUpdate({
    bio: 'Olá',
    masterrole: true,
    role: 'admin',
    status: 'active',
    stripe_account_id: 'acct_x',
  });
  expect(data).toEqual({ bio: 'Olá' });
});

it('normaliza CPF/CNPJ e textos vazios', () => {
  expect(
    parseProfileUpdate({
      bank_holder_document: '123.456.789-09',
      pix_key: '  ',
    }),
  ).toEqual({
    bank_holder_document: '12345678909',
    pix_key: null,
  });
});

it('recusa documento, links e tamanhos inválidos', () => {
  expect(() => parseProfileUpdate({ bank_holder_document: '123' })).toThrow(
    /CPF/,
  );
  expect(() =>
    parseProfileUpdate({ avatar_url: 'javascript:alert(1)' }),
  ).toThrow(/foto/);
  expect(() =>
    parseProfileUpdate({ roblox_profile_url: 'roblox.com/user' }),
  ).toThrow(/http/);
  expect(() => parseProfileUpdate({ pix_key: 'x'.repeat(101) })).toThrow(/Pix/);
  expect(() =>
    parseProfileUpdate({ bank_account_type: 'investimento' }),
  ).toThrow();
});

it('aceita imagens enviadas pela plataforma e links externos', () => {
  expect(
    parseProfileUpdate({
      avatar_url: '/uploads/images/a.png',
      banner_url: 'https://cdn.exemplo.com/b.jpg',
    }),
  ).toEqual({
    avatar_url: '/uploads/images/a.png',
    banner_url: 'https://cdn.exemplo.com/b.jpg',
  });
});
