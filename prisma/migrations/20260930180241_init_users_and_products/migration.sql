BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[users] (
    [user_id] INT NOT NULL IDENTITY(1,1),
    [username] NVARCHAR(50) NOT NULL,
    [email] NVARCHAR(255) NOT NULL,
    [password_hash] NVARCHAR(255) NOT NULL,
    [avatar_url] NVARCHAR(255),
    [roblox_user_id] NVARCHAR(50),
    [role] NVARCHAR(20) NOT NULL CONSTRAINT [users_role_df] DEFAULT 'buyer',
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [users_status_df] DEFAULT 'active',
    [created_at] DATETIME2 NOT NULL CONSTRAINT [users_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [users_pkey] PRIMARY KEY CLUSTERED ([user_id]),
    CONSTRAINT [users_username_key] UNIQUE NONCLUSTERED ([username]),
    CONSTRAINT [users_email_key] UNIQUE NONCLUSTERED ([email])
);

-- CreateTable
CREATE TABLE [dbo].[products] (
    [product_id] INT NOT NULL IDENTITY(1,1),
    [name] NVARCHAR(120) NOT NULL,
    [description] NVARCHAR(max) NOT NULL,
    [price] DECIMAL(10,2) NOT NULL,
    [stock] INT NOT NULL CONSTRAINT [products_stock_df] DEFAULT 0,
    [category] NVARCHAR(50) NOT NULL,
    [active] BIT NOT NULL CONSTRAINT [products_active_df] DEFAULT 1,
    [creator_id] INT,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [products_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [products_pkey] PRIMARY KEY CLUSTERED ([product_id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [users_status_idx] ON [dbo].[users]([status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [products_category_idx] ON [dbo].[products]([category]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [products_active_idx] ON [dbo].[products]([active]);

-- AddForeignKey
ALTER TABLE [dbo].[products] ADD CONSTRAINT [products_creator_id_fkey] FOREIGN KEY ([creator_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
