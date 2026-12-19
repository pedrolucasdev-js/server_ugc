-- Taxa fixa da plataforma cobrada no sinal do pedido personalizado (mesma taxa da loja).
-- NULL = proposta antiga, cobrada no modelo anterior (2,5% do vendedor).
IF COL_LENGTH(N'dbo.custom_orders', N'platform_fee_cents') IS NULL
BEGIN
    ALTER TABLE [dbo].[custom_orders] ADD [platform_fee_cents] INT NULL;
END;
