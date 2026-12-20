# Ambiente de teste grátis: Neon (PostgreSQL) + Render + Vercel

Guia para colocar o marketplace no ar **só para demonstração**, sem VPS e **sem cartão de crédito**.
Para produção, use o VPS (`deploy/README.md` na pasta raiz do projeto).

| Parte              | Serviço                     | Repositório            |
| ------------------ | --------------------------- | ---------------------- |
| Banco (PostgreSQL) | Neon (plano Free)           | —                      |
| API                | Render (Docker, plano Free) | `server_ugc` (este)    |
| Front              | Vercel (Hobby)              | `marketplaceUGV_front` |

Ordem: **banco → API → front → voltar na API e informar o endereço do front.**

---

## 1. Banco no Neon

1. Entre em <https://neon.tech> com sua conta do GitHub ou Google (o plano Free não pede cartão).
2. **Create project**:
   - Nome: ex. `marketplace`
   - Postgres: a versão padrão
   - Região: a **mesma região do Render** (o Render grátis costuma ficar em _Oregon_, então
     escolha _AWS US West (Oregon)_). Banco e API perto um do outro deixam o site mais rápido.
3. No painel do projeto, clique em **Connect**. Deixe **Connection pooling desligado** e copie a
   connection string. Ela tem este formato:

```
postgresql://USUARIO:SENHA@ep-xxxx.us-west-2.aws.neon.tech/neondb?sslmode=require
```

Acrescente `&connect_timeout=30` no final: o banco grátis **suspende após alguns minutos sem uso**
e leva alguns segundos para voltar.

> Não precisa liberar IP/firewall: o Neon aceita conexões de qualquer lugar, protegidas pela senha e por SSL.

### Criar as tabelas (do seu PC, na pasta `server_0.1v`)

```powershell
$env:DATABASE_URL = "postgresql://USUARIO:SENHA@ep-xxxx.us-west-2.aws.neon.tech/neondb?sslmode=require&connect_timeout=30"
npx prisma migrate deploy
Remove-Item Env:DATABASE_URL
```

A migration inicial já cria as categorias padrão, a taxa da plataforma e o banner da loja.

---

## 2. API no Render

1. Entre em <https://render.com> com sua conta do GitHub.
2. **New → Blueprint** → escolha o repositório `server_ugc`. O Render lê o `render.yaml` deste repositório.
3. Ele vai pedir os valores marcados como "preencher". Use:

| Variável                          | Valor                                                                      |
| --------------------------------- | -------------------------------------------------------------------------- |
| `DATABASE_URL`                    | a connection string do passo 1                                             |
| `DATA_ENCRYPTION_KEY`             | 64 caracteres hex, gere com `npm run security:generate-key`                |
| `ASAAS_SUBACCOUNT_ENCRYPTION_KEY` | outra chave gerada com o mesmo comando                                     |
| `CLIENT_URL`                      | deixe `https://localhost` por enquanto; troque no passo 4                  |
| `CORS_ORIGIN`                     | vazio (ou outros endereços do front, separados por vírgula)                |
| `ASAAS_SANDBOX_API_KEY`           | sua chave do **sandbox** do Asaas (ou vazio, se não for mostrar pagamento) |
| `ASAAS_CHECKOUT_CLIENT_URL`       | igual a `CLIENT_URL`                                                       |
| `ASAAS_WEBHOOK_URL`               | `https://SUA-API.onrender.com/api/asaas/webhook`                           |
| `STRIPE_*`                        | chaves de **teste** (`sk_test_...`) ou vazio                               |

`JWT_SECRET` e os tokens de webhook do Asaas são gerados automaticamente pelo Render.
Os demais valores (`NODE_ENV`, `TRUST_PROXY`, antivírus desligado etc.) já estão no `render.yaml`.

4. Aguarde o build (alguns minutos). Teste:
   - `https://SUA-API.onrender.com/health` → `{"status":"ok"...}`
   - `https://SUA-API.onrender.com/health/ready` → confirma a conexão com o banco
   - `https://SUA-API.onrender.com/docs` → documentação da API

> **Guarde a `DATA_ENCRYPTION_KEY`.** Sem ela, os dados bancários já gravados ficam ilegíveis.

---

## 3. Front na Vercel

1. Entre em <https://vercel.com> com o GitHub → **Add New → Project** → `marketplaceUGV_front`.
   O `vercel.json` do repositório já configura Next.js + pnpm.
2. Em **Environment Variables**, antes de clicar em Deploy:

| Variável               | Valor                                             |
| ---------------------- | ------------------------------------------------- |
| `NEXT_PUBLIC_API_URL`  | `https://SUA-API.onrender.com`                    |
| `API_INTERNAL_URL`     | `https://SUA-API.onrender.com`                    |
| `NEXT_PUBLIC_NO_INDEX` | `true` (não aparece no Google enquanto for teste) |

3. **Deploy.** O endereço fica algo como `https://marketplace-ugv-front.vercel.app`.

> Essas variáveis entram no build. Se mudar alguma depois, faça **Redeploy** na Vercel.

---

## 4. Ligar a API ao front

No Render → serviço `marketplace-api` → **Environment**:

- `CLIENT_URL` = endereço da Vercel (ex.: `https://marketplace-ugv-front.vercel.app`)
- `ASAAS_CHECKOUT_CLIENT_URL` = o mesmo endereço

Salve (o Render reinicia a API). Pronto: abra o endereço da Vercel.

---

## Limitações do plano grátis (avise a cliente que é ambiente de teste)

- **A API dorme após ~15 minutos sem acesso.** O primeiro acesso demora ~50 s. Abra o site antes da reunião.
- **O banco também suspende sem uso** (alguns segundos para voltar). O plano Free do Neon tem 0,5 GB de armazenamento.
- **Uploads somem** quando o Render reinicia ou faz deploy: o disco do plano grátis não é permanente.
  Cadastre os produtos de exemplo pouco antes de apresentar. (Os dados do banco continuam.)
- **Antivírus desligado** (`UGC_ANTIVIRUS_OPTIONAL=true`): os 512 MB de RAM não comportam o ClamAV.
  Nunca use essa opção em produção.
- Pagamentos ficam em modo de teste (Asaas sandbox / Stripe test).

## Problemas comuns

| Sintoma                                                    | Causa provável                                                                  |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Front carrega mas não lista nada / erro de CORS no console | `CLIENT_URL` no Render diferente do endereço da Vercel (sem `/` no final)       |
| `/health` ok, `/health/ready` com erro 503                 | `DATABASE_URL` errada no Render (copie de novo do Neon, com `?sslmode=require`) |
| API não sobe: "Configuração de produção inválida"          | `DATA_ENCRYPTION_KEY` não tem 64 caracteres hex, ou `DATABASE_URL` vazia        |
| Imagens dos produtos quebradas após alguns dias            | o Render reiniciou e os uploads foram apagados (limitação do plano grátis)      |
| Front ainda aponta para a API antiga                       | mudou variável na Vercel e não fez Redeploy                                     |
