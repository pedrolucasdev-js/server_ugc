IF COL_LENGTH(N'dbo.custom_orders', N'asaas_transfer_reference') IS NULL
BEGIN
    ALTER TABLE [dbo].[custom_orders] ADD [asaas_transfer_reference] NVARCHAR(49) NULL;
END;
