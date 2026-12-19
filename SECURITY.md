# Política de segurança

## Como reportar uma vulnerabilidade

Encontrou uma falha de segurança? **Não abra uma issue pública.** Envie os detalhes para o contato
publicado em `https://SEU_DOMINIO/.well-known/security.txt` com:

- descrição do problema e impacto;
- passos para reproduzir (URL, requisição, conta de teste usada);
- sua sugestão de correção, se tiver.

Respondemos em até 5 dias úteis e avisamos quando a correção for publicada.

## Regras para quem desenvolve

- Nunca faça commit de `.env`, `.env.production`, chaves, certificados (`*.pem`) ou backups do banco.
- Segredos de produção ficam apenas na VPS (`chmod 600`). `DATA_ENCRYPTION_KEY` e
  `ASAAS_SUBACCOUNT_ENCRYPTION_KEY` também devem ter cópia segura fora dela.
- Toda entrada do usuário é validada no servidor (schemas Fastify/Zod), mesmo que o front já valide.
- Erros enviados ao cliente nunca expõem SQL, stack trace ou segredos (ver `errorHandler`).
- Uploads passam por validação de conteúdo e antivírus; entregáveis só saem pela rota de download autenticada.
- Atualize dependências com frequência (`npm audit` / `pnpm audit`) e revise alterações em rotas de pagamento,
  autenticação e upload com atenção redobrada.
