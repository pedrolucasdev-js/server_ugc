BEGIN TRY

BEGIN TRAN;

-- DropForeignKey
IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'products_creator_id_fkey')
    ALTER TABLE [dbo].[products] DROP CONSTRAINT [products_creator_id_fkey];

-- DropTable
IF OBJECT_ID(N'[dbo].[products]', N'U') IS NOT NULL
    DROP TABLE [dbo].[products];

-- CreateTable
CREATE TABLE [dbo].[products] (
    [item_id] INT NOT NULL IDENTITY(1,1),
    [creator_id] INT,
    [category_id] INT,
    [title] NVARCHAR(150) NOT NULL,
    [description] NVARCHAR(max),
    [price] DECIMAL(10,2) NOT NULL,
    [currency] CHAR(3) NOT NULL CONSTRAINT [products_currency_df] DEFAULT 'BRL',
    [roblox_asset_id] NVARCHAR(50),
    [asset_type] NVARCHAR(20) NOT NULL,
    [thumbnail_url] NVARCHAR(255),
    [preview_images] NVARCHAR(max),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [products_status_df] DEFAULT 'draft',
    [tags] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [products_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [products_pkey] PRIMARY KEY CLUSTERED ([item_id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [products_status_idx] ON [dbo].[products]([status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [products_asset_type_idx] ON [dbo].[products]([asset_type]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [products_category_id_idx] ON [dbo].[products]([category_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [products_creator_id_idx] ON [dbo].[products]([creator_id]);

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
