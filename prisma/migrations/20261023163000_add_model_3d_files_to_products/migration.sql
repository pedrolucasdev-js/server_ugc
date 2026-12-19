BEGIN TRY

BEGIN TRAN;

-- Adiciona a coluna model_3d_files na tabela products para armazenar múltiplos arquivos 3D e pacotes
IF COL_LENGTH(N'[dbo].[products]', N'model_3d_files') IS NULL
BEGIN
    ALTER TABLE [dbo].[products] ADD [model_3d_files] NVARCHAR(MAX) NULL;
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
