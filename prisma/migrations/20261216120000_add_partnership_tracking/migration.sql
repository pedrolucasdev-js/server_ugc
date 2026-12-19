-- Acompanhamento das propostas de parceria: tipo do proponente, link, status e notas internas.
IF COL_LENGTH(N'dbo.partnership_requests', N'partner_type') IS NULL
BEGIN
    ALTER TABLE [dbo].[partnership_requests] ADD [partner_type] NVARCHAR(20) NOT NULL
        CONSTRAINT [partnership_requests_partner_type_df] DEFAULT N'other';
END;
IF COL_LENGTH(N'dbo.partnership_requests', N'link') IS NULL
BEGIN
    ALTER TABLE [dbo].[partnership_requests] ADD [link] NVARCHAR(300) NULL;
END;
IF COL_LENGTH(N'dbo.partnership_requests', N'status') IS NULL
BEGIN
    ALTER TABLE [dbo].[partnership_requests] ADD [status] NVARCHAR(20) NOT NULL
        CONSTRAINT [partnership_requests_status_df] DEFAULT N'new';
END;
IF COL_LENGTH(N'dbo.partnership_requests', N'admin_notes') IS NULL
BEGIN
    ALTER TABLE [dbo].[partnership_requests] ADD [admin_notes] NVARCHAR(2000) NULL;
END;
IF COL_LENGTH(N'dbo.partnership_requests', N'updated_at') IS NULL
BEGIN
    ALTER TABLE [dbo].[partnership_requests] ADD [updated_at] DATETIME2 NOT NULL
        CONSTRAINT [partnership_requests_updated_at_df] DEFAULT CURRENT_TIMESTAMP;
END;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'partnership_requests_status_idx')
BEGIN
    CREATE NONCLUSTERED INDEX [partnership_requests_status_idx]
        ON [dbo].[partnership_requests]([status]);
END;
