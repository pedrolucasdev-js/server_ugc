CREATE TABLE [dbo].[partnership_requests] (
    [id] INT NOT NULL IDENTITY(1,1),
    [submitted_by] INT NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [email] NVARCHAR(254) NOT NULL,
    [message] NVARCHAR(3000) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [partnership_requests_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [partnership_requests_pkey] PRIMARY KEY CLUSTERED ([id])
);
