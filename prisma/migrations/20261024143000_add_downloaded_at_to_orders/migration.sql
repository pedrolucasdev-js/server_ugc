BEGIN TRY

BEGIN TRAN;

-- Adiciona a coluna downloaded_at na tabela orders para registrar quando o comprador baixou os arquivos 3D
IF COL_LENGTH(N'[dbo].[orders]', N'downloaded_at') IS NULL
BEGIN
    ALTER TABLE [dbo].[orders] ADD [downloaded_at] DATETIME NULL;
END;

-- Adiciona a coluna downloaded_at na tabela order_items para registrar download individual por item
IF COL_LENGTH(N'[dbo].[order_items]', N'downloaded_at') IS NULL
BEGIN
    ALTER TABLE [dbo].[order_items] ADD [downloaded_at] DATETIME NULL;
END;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW;

END CATCH
