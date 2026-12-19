IF COL_LENGTH('dbo.orders', 'asaas_checkout_id') IS NULL
    ALTER TABLE [dbo].[orders] ADD [asaas_checkout_id] NVARCHAR(100);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.orders') AND name = 'orders_asaas_checkout_unique')
    EXEC(N'CREATE UNIQUE INDEX [orders_asaas_checkout_unique] ON [dbo].[orders] ([asaas_checkout_id]) WHERE [asaas_checkout_id] IS NOT NULL');
