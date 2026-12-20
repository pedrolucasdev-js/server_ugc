-- Amplia as colunas de dados bancários e Pix para comportar os valores criptografados
-- (AES-256-GCM, formato "enc:v1:<base64>"). Depois de aplicar, execute
-- `npm run security:encrypt-bank-data` para criptografar os registros já existentes.
ALTER TABLE [dbo].[users] ALTER COLUMN [pix_key] NVARCHAR(1000) NULL;
ALTER TABLE [dbo].[users] ALTER COLUMN [bank_name] NVARCHAR(1000) NULL;
ALTER TABLE [dbo].[users] ALTER COLUMN [bank_agency] NVARCHAR(1000) NULL;
ALTER TABLE [dbo].[users] ALTER COLUMN [bank_account] NVARCHAR(1000) NULL;
ALTER TABLE [dbo].[users] ALTER COLUMN [bank_holder_name] NVARCHAR(1000) NULL;
ALTER TABLE [dbo].[users] ALTER COLUMN [bank_holder_document] NVARCHAR(1000) NULL;
