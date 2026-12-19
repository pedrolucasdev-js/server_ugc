BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'[dbo].[orders]', N'stripe_session_id') IS NULL
    ALTER TABLE [dbo].[orders] ADD [stripe_session_id] NVARCHAR(255) NULL;

IF COL_LENGTH(N'[dbo].[orders]', N'stripe_payment_intent_id') IS NULL
    ALTER TABLE [dbo].[orders] ADD [stripe_payment_intent_id] NVARCHAR(255) NULL;

IF COL_LENGTH(N'[dbo].[orders]', N'refund_reason') IS NULL
    ALTER TABLE [dbo].[orders] ADD [refund_reason] NVARCHAR(MAX) NULL;

IF COL_LENGTH(N'[dbo].[orders]', N'refunded_at') IS NULL
    ALTER TABLE [dbo].[orders] ADD [refunded_at] DATETIME2 NULL;

IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'orders_stripe_session_id_idx' AND object_id = OBJECT_ID('dbo.orders'))
    CREATE NONCLUSTERED INDEX [orders_stripe_session_id_idx] ON [dbo].[orders]([stripe_session_id]);

IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'orders_stripe_payment_intent_id_idx' AND object_id = OBJECT_ID('dbo.orders'))
    CREATE NONCLUSTERED INDEX [orders_stripe_payment_intent_id_idx] ON [dbo].[orders]([stripe_payment_intent_id]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
