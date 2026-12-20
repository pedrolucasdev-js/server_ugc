BEGIN TRY

BEGIN TRAN;

-- Colunas de Repasse e Stripe Connect na tabela users
IF COL_LENGTH(N'[dbo].[users]', N'stripe_account_id') IS NULL
    ALTER TABLE [dbo].[users] ADD [stripe_account_id] NVARCHAR(100) NULL;

IF COL_LENGTH(N'[dbo].[users]', N'stripe_account_status') IS NULL
    ALTER TABLE [dbo].[users] ADD [stripe_account_status] NVARCHAR(30) DEFAULT 'unconfigured';

IF COL_LENGTH(N'[dbo].[users]', N'bank_name') IS NULL
    ALTER TABLE [dbo].[users] ADD [bank_name] NVARCHAR(100) NULL;

IF COL_LENGTH(N'[dbo].[users]', N'bank_agency') IS NULL
    ALTER TABLE [dbo].[users] ADD [bank_agency] NVARCHAR(30) NULL;

IF COL_LENGTH(N'[dbo].[users]', N'bank_account') IS NULL
    ALTER TABLE [dbo].[users] ADD [bank_account] NVARCHAR(50) NULL;

IF COL_LENGTH(N'[dbo].[users]', N'bank_account_type') IS NULL
    ALTER TABLE [dbo].[users] ADD [bank_account_type] NVARCHAR(20) DEFAULT 'corrente';

IF COL_LENGTH(N'[dbo].[users]', N'bank_holder_name') IS NULL
    ALTER TABLE [dbo].[users] ADD [bank_holder_name] NVARCHAR(150) NULL;

IF COL_LENGTH(N'[dbo].[users]', N'bank_holder_document') IS NULL
    ALTER TABLE [dbo].[users] ADD [bank_holder_document] NVARCHAR(30) NULL;

-- Coluna de Taxa de Plataforma (2.5%) na tabela orders
IF COL_LENGTH(N'[dbo].[orders]', N'platform_fee') IS NULL
    ALTER TABLE [dbo].[orders] ADD [platform_fee] DECIMAL(10, 2) DEFAULT 0;

-- Colunas de Taxa de Plataforma (2.5%) e Repasse Líquido do Criador (97.5%) na tabela order_items
IF COL_LENGTH(N'[dbo].[order_items]', N'platform_fee') IS NULL
    ALTER TABLE [dbo].[order_items] ADD [platform_fee] DECIMAL(10, 2) DEFAULT 0;

IF COL_LENGTH(N'[dbo].[order_items]', N'seller_amount') IS NULL
    ALTER TABLE [dbo].[order_items] ADD [seller_amount] DECIMAL(10, 2) DEFAULT 0;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
