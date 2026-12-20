IF COL_LENGTH(N'dbo.partnership_requests', N'phone') IS NULL
BEGIN
    ALTER TABLE [dbo].[partnership_requests] ADD [phone] NVARCHAR(120) NULL;
END;
