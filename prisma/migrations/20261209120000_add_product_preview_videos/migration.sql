IF COL_LENGTH(N'dbo.products', N'preview_videos') IS NULL
BEGIN
    ALTER TABLE [dbo].[products] ADD [preview_videos] NVARCHAR(MAX) NULL;
END;
