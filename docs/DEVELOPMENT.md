# Desenvolvimento em dupla

## Regra principal

Cada desenvolvedor trabalha em sua própria branch e, preferencialmente, em seu próprio banco local.

### Branches

- `main`: produção
- `develop`: integração
- `feature/*`: desenvolvimento
- `fix/*`: correções

### Banco

Não commitar:

- `.env`
- backups `.bak`
- `.mdf`
- `.ldf`

Commite:

- `prisma/schema.prisma`
- `prisma/migrations/*`

### Conflitos

Se houver conflito no `schema.prisma` ou migrations, parem e resolvam juntos antes de fazer merge.

Evitem duas migrations diferentes para a mesma alteração da mesma tabela ao mesmo tempo.
