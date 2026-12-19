-- Impressão digital (HMAC) da chave Pix de destino do saque, usada pelo webhook de
-- validação de saque do Asaas para conferir que o destino não foi trocado.
IF COL_LENGTH(N'dbo.seller_withdrawals', N'destination_hash') IS NULL
BEGIN
    ALTER TABLE [dbo].[seller_withdrawals] ADD [destination_hash] NVARCHAR(64) NULL;
END;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'seller_withdrawals_asaas_transfer_id_idx')
BEGIN
    CREATE NONCLUSTERED INDEX [seller_withdrawals_asaas_transfer_id_idx]
        ON [dbo].[seller_withdrawals]([asaas_transfer_id]);
END;
