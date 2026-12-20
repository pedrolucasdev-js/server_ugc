## Segurança dos dados bancários

A chave Pix, o banco, a agência, a conta, o nome e o CPF/CNPJ do titular são
gravados criptografados (AES-256-GCM) na tabela `users`. A chave fica fora do
banco, na variável `DATA_ENCRYPTION_KEY` (64 caracteres hexadecimais).

1. Gere a chave com `npm run security:generate-key` e salve em `.env` e em um
   cofre de senhas. **Sem essa chave não é possível ler os dados já salvos.**
2. Aplique a migração `20261210120000_encrypt_user_bank_data`.
3. Execute `npm run security:encrypt-bank-data` para criptografar os registros
   antigos. O comando pode ser repetido sem risco.

Em produção a API não inicia sem `DATA_ENCRYPTION_KEY` e `JWT_SECRET`.

## Produção

- `/docs` (Swagger) fica desligado em produção; use `ENABLE_API_DOCS=true` só se precisar.
- Atrás de proxy reverso, defina `TRUST_PROXY=true` para que os limites de
  tentativas usem o IP real do visitante.
- Sirva a API apenas por HTTPS; o cabeçalho HSTS é enviado em produção.

## Upload de produtos UGC

Configure `UGC_CLAMSCAN_PATH` com o caminho absoluto do executável do ClamAV
(`clamscan` ou `clamscan.exe`) no ambiente da API. Instale as assinaturas e
mantenha-as atualizadas com o `freshclam`. O upload de arquivos entregáveis
retorna HTTP 503 quando o antivírus está ausente ou indisponível. Imagens
públicas passam pela validação de conteúdo e também pelo antivírus quando
configurado.

O backend guarda os arquivos temporários em `.upload-staging`, fora de
`uploads`. Cada envio aceita até 20 arquivos, com limite de 200 MB por
entregável e 400 MB por lote. A prévia de imagem/vídeo aceita até 20 MB por
arquivo. Os pacotes ZIP têm limite de 1.000 entradas e 400 MB descompactados,
com até 200 MB por arquivo interno. Se houver um proxy à frente da API,
o limite do corpo HTTP deve comportar o lote e os cabeçalhos multipart.
Arquivos de texto têm limite de 8 MB.

No ambiente Windows, se as assinaturas do ClamAV estiverem em um diretório
separado, configure também `UGC_CLAMAV_DATABASE_PATH` com o caminho desse diretório.

## Checkout Asaas

Para testar localmente, crie `.env.sandbox` com `ASAAS_SANDBOX_API_KEY` e execute
`npm run check:asaas-sandbox` para validar a chave com uma consulta somente de leitura.
O comando `npm run dev:asaas-sandbox` reaproveita `DATABASE_URL` e
`ASAAS_CHECKOUT_CLIENT_URL` do ambiente habitual quando os campos em
`.env.sandbox` estiverem vazios. Os pedidos de teste são gravados no banco
selecionado. Use compradores e vendedores de teste cadastrados no Sandbox.
Configure `ASAAS_WEBHOOK_URL` e `ASAAS_WEBHOOK_TOKEN` do Sandbox, além de
`ASAAS_SUBACCOUNT_ENCRYPTION_KEY` com uma chave de 32 bytes em hexadecimal.
Em produção, configure `ASAAS_ENV=production` e `ASAAS_API_KEY` no ambiente habitual.

Configure `ASAAS_CHECKOUT_CLIENT_URL` com a URL HTTPS da loja. Se a variável
estiver vazia, o checkout usa `CLIENT_URL`. Configure `ASAAS_WEBHOOK_URL` com o
endereço público HTTPS da API seguido de `/api/asaas/webhook`. No painel Asaas,
cadastre esse webhook com o mesmo token de `ASAAS_WEBHOOK_TOKEN` e os eventos:

- Checkouts: `CHECKOUT_PAID`, `CHECKOUT_CANCELED`, `CHECKOUT_EXPIRED`;
- Cobranças: `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`, `PAYMENT_REFUNDED`,
  `PAYMENT_CHARGEBACK_REQUESTED`;
- Transferências: `TRANSFER_DONE`, `TRANSFER_FAILED`, `TRANSFER_CANCELLED`
  (repasse do sinal das propostas do chat).

Os demais grupos não são tratados pela API. A conta principal precisa de split habilitado.

O cliente pode solicitar o estorno integral de pedidos Pix ou cartão em
Meus Pedidos. A chave da conta principal deve permitir estornos. A API
confirma a devolução pelo evento `PAYMENT_REFUNDED` ou pela consulta da
cobrança vinculada. Se o envio ficar inconclusivo, confira a cobrança no
Asaas antes de tentar um novo estorno.

## Checkout de propostas no chat

Use a mesma configuração Asaas do carrinho e aplique as migrações do banco.
No webhook da conta principal, habilite também `TRANSFER_DONE`,
`TRANSFER_FAILED` e `TRANSFER_CANCELLED`.

O chat também aceita `PAYMENT_CONFIRMED` e `PAYMENT_RECEIVED` para cobranças
vinculadas a um checkout de proposta. Se a fila estiver pausada, o comprador pode
usar **Já paguei, verificar pagamento** no chat para consultar a cobrança já
vinculada. Nos Logs de Webhooks do Asaas, confirme o erro de entrega, corrija a
causa e reative a fila para receber os eventos pendentes.

O sinal entra na conta principal sem divisão automática. O saldo final usa split
e pode ser pago após o vendedor marcar a entrega como pronta. Quando o sinal
estiver liquidado e o comprador aprovar a entrega no chat, a API transfere 97,5%
do sinal líquido para a subconta do vendedor. Um repasse sem confirmação fica
em processamento até a conciliação pelo webhook. Em caso de timeout sem evento,
consulte a referência registrada em `asaas_transfer_reference` no Asaas antes
de repetir o repasse. Mantenha saldo suficiente na conta principal para sinais pendentes.

## Saque do vendedor sem código SMS

O vendedor saca na Carteira (`/admin/financeiro`) para a chave Pix cadastrada ali ou para o
CPF/CNPJ do titular da conta Asaas. Todo saque e toda troca de chave pedem a senha da conta.

Por padrão o Asaas trata transferências pedidas pela API como evento crítico e pede um código
por SMS ou aprovação no app. Para o saque sair direto, sem o vendedor entrar no Asaas:

1. Gere um token com `npm run security:generate-key` e salve em `ASAAS_TRANSFER_VALIDATION_TOKEN`.
2. Aplique as migrações `20261214120000_add_seller_withdrawals` e
   `20261215120000_add_withdrawal_destination_hash`.
3. Na **conta principal** do Asaas, em _Menu do usuário > Integrações > Mecanismos de segurança_,
   ative a validação de saque via webhook com:
   - URL: endereço HTTPS público da API seguido de `/api/asaas/transfer-validation/webhook`;
   - token: o mesmo valor de `ASAAS_TRANSFER_VALIDATION_TOKEN`;
   - e-mail para avisos de falha.
     Deixe desmarcado "validar também saques via interface", para que os saques manuais do dono
     continuem pedindo o código. Ative "autorização para Splits de Pagamento" e "estornos Pix" só
     se quiser que eles também passem pela API (ela aprova splits para carteiras de vendedores e
     estornos pedidos em Meus Pedidos).
4. Em _Integrações > Segurança_, cadastre o **IP fixo de saída** do servidor da API na whitelist
   e desligue o evento crítico para esse IP. A configuração da conta principal vale também para
   as subcontas dos vendedores.

Com isso o Asaas consulta a API cerca de 5 segundos depois de cada operação. A API aprova somente:
saques registrados na plataforma (mesmo id, mesmo valor e mesma chave de destino), repasses de
propostas do chat aguardando envio, splits para carteiras de vendedores e estornos pedidos em
Meus Pedidos. Todo o resto é recusado, e o Asaas cancela a operação. Se o webhook falhar três
vezes, o Asaas também cancela. Confirme com o suporte do Asaas que a sua conta permite desligar
o evento crítico por IP.
