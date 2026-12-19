BEGIN TRY

BEGIN TRAN;

-- 1. Criação da tabela categories se não existir
IF OBJECT_ID(N'[dbo].[categories]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[categories] (
        [category_id] INT NOT NULL IDENTITY(1,1),
        [name] NVARCHAR(100) NOT NULL,
        [slug] NVARCHAR(100) NOT NULL,
        [asset_type] NVARCHAR(20) NOT NULL,
        [description] NVARCHAR(max),
        [icon_url] NVARCHAR(max),
        [status] NVARCHAR(20) NOT NULL CONSTRAINT [categories_status_df] DEFAULT 'active',
        [created_at] DATETIME2 NOT NULL CONSTRAINT [categories_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        [updated_at] DATETIME2 NOT NULL,
        CONSTRAINT [categories_pkey] PRIMARY KEY CLUSTERED ([category_id]),
        CONSTRAINT [categories_name_key] UNIQUE NONCLUSTERED ([name]),
        CONSTRAINT [categories_slug_key] UNIQUE NONCLUSTERED ([slug])
    );
    CREATE NONCLUSTERED INDEX [categories_status_idx] ON [dbo].[categories]([status]);
    CREATE NONCLUSTERED INDEX [categories_asset_type_idx] ON [dbo].[categories]([asset_type]);
END;

-- 2. Atualizar colunas da tabela users para perfil de vendedor
IF COL_LENGTH(N'[dbo].[users]', N'bio') IS NULL
    ALTER TABLE [dbo].[users] ADD [bio] NVARCHAR(max) NULL;
IF COL_LENGTH(N'[dbo].[users]', N'banner_url') IS NULL
    ALTER TABLE [dbo].[users] ADD [banner_url] NVARCHAR(max) NULL;
IF COL_LENGTH(N'[dbo].[users]', N'pix_key') IS NULL
    ALTER TABLE [dbo].[users] ADD [pix_key] NVARCHAR(100) NULL;
IF COL_LENGTH(N'[dbo].[users]', N'roblox_profile_url') IS NULL
    ALTER TABLE [dbo].[users] ADD [roblox_profile_url] NVARCHAR(255) NULL;

-- 3. Atualizar colunas da tabela products (multi-ângulo e 3D)
IF COL_LENGTH(N'[dbo].[products]', N'image_front_url') IS NULL
    ALTER TABLE [dbo].[products] ADD [image_front_url] NVARCHAR(max) NULL;
IF COL_LENGTH(N'[dbo].[products]', N'image_back_url') IS NULL
    ALTER TABLE [dbo].[products] ADD [image_back_url] NVARCHAR(max) NULL;
IF COL_LENGTH(N'[dbo].[products]', N'image_left_url') IS NULL
    ALTER TABLE [dbo].[products] ADD [image_left_url] NVARCHAR(max) NULL;
IF COL_LENGTH(N'[dbo].[products]', N'image_right_url') IS NULL
    ALTER TABLE [dbo].[products] ADD [image_right_url] NVARCHAR(max) NULL;
IF COL_LENGTH(N'[dbo].[products]', N'model_3d_url') IS NULL
    ALTER TABLE [dbo].[products] ADD [model_3d_url] NVARCHAR(max) NULL;
IF COL_LENGTH(N'[dbo].[products]', N'model_3d_filename') IS NULL
    ALTER TABLE [dbo].[products] ADD [model_3d_filename] NVARCHAR(255) NULL;
IF COL_LENGTH(N'[dbo].[products]', N'model_3d_format') IS NULL
    ALTER TABLE [dbo].[products] ADD [model_3d_format] NVARCHAR(20) NULL;
IF COL_LENGTH(N'[dbo].[products]', N'model_3d_filesize') IS NULL
    ALTER TABLE [dbo].[products] ADD [model_3d_filesize] INT NULL;
IF COL_LENGTH(N'[dbo].[products]', N'category_id') IS NULL
    ALTER TABLE [dbo].[products] ADD [category_id] INT NULL;

-- 4. Criação da tabela orders se não existir
IF OBJECT_ID(N'[dbo].[orders]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[orders] (
        [order_id] INT NOT NULL IDENTITY(1,1),
        [buyer_id] INT NOT NULL,
        [total_price] DECIMAL(10,2) NOT NULL,
        [currency] CHAR(3) NOT NULL CONSTRAINT [orders_currency_df] DEFAULT 'BRL',
        [total_robux] INT NOT NULL CONSTRAINT [orders_total_robux_df] DEFAULT 0,
        [status] NVARCHAR(20) NOT NULL CONSTRAINT [orders_status_df] DEFAULT 'completed',
        [transaction_code] NVARCHAR(50) NOT NULL,
        [created_at] DATETIME2 NOT NULL CONSTRAINT [orders_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        [updated_at] DATETIME2 NOT NULL,
        CONSTRAINT [orders_pkey] PRIMARY KEY CLUSTERED ([order_id]),
        CONSTRAINT [orders_transaction_code_key] UNIQUE NONCLUSTERED ([transaction_code])
    );
    CREATE NONCLUSTERED INDEX [orders_buyer_id_idx] ON [dbo].[orders]([buyer_id]);
    CREATE NONCLUSTERED INDEX [orders_status_idx] ON [dbo].[orders]([status]);
    ALTER TABLE [dbo].[orders] ADD CONSTRAINT [orders_buyer_id_fkey] FOREIGN KEY ([buyer_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
END;

-- 5. Criação da tabela order_items se não existir
IF OBJECT_ID(N'[dbo].[order_items]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[order_items] (
        [order_item_id] INT NOT NULL IDENTITY(1,1),
        [order_id] INT NOT NULL,
        [product_id] INT NOT NULL,
        [seller_id] INT,
        [quantity] INT NOT NULL CONSTRAINT [order_items_quantity_df] DEFAULT 1,
        [price_at_purchase] DECIMAL(10,2) NOT NULL,
        [robux_at_purchase] INT NOT NULL CONSTRAINT [order_items_robux_at_purchase_df] DEFAULT 0,
        [created_at] DATETIME2 NOT NULL CONSTRAINT [order_items_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [order_items_pkey] PRIMARY KEY CLUSTERED ([order_item_id])
    );
    CREATE NONCLUSTERED INDEX [order_items_order_id_idx] ON [dbo].[order_items]([order_id]);
    CREATE NONCLUSTERED INDEX [order_items_product_id_idx] ON [dbo].[order_items]([product_id]);
    CREATE NONCLUSTERED INDEX [order_items_seller_id_idx] ON [dbo].[order_items]([seller_id]);
    ALTER TABLE [dbo].[order_items] ADD CONSTRAINT [order_items_order_id_fkey] FOREIGN KEY ([order_id]) REFERENCES [dbo].[orders]([order_id]) ON DELETE CASCADE ON UPDATE NO ACTION;
    ALTER TABLE [dbo].[order_items] ADD CONSTRAINT [order_items_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([item_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
    ALTER TABLE [dbo].[order_items] ADD CONSTRAINT [order_items_seller_id_fkey] FOREIGN KEY ([seller_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE SET NULL ON UPDATE NO ACTION;
END;

-- 6. Criação da tabela notifications se não existir
IF OBJECT_ID(N'[dbo].[notifications]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[notifications] (
        [notification_id] INT NOT NULL IDENTITY(1,1),
        [user_id] INT NOT NULL,
        [title] NVARCHAR(150) NOT NULL,
        [message] NVARCHAR(max) NOT NULL,
        [type] NVARCHAR(30) NOT NULL CONSTRAINT [notifications_type_df] DEFAULT 'sale',
        [is_read] BIT NOT NULL CONSTRAINT [notifications_is_read_df] DEFAULT 0,
        [order_id] INT,
        [created_at] DATETIME2 NOT NULL CONSTRAINT [notifications_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [notifications_pkey] PRIMARY KEY CLUSTERED ([notification_id])
    );
    CREATE NONCLUSTERED INDEX [notifications_user_id_idx] ON [dbo].[notifications]([user_id]);
    CREATE NONCLUSTERED INDEX [notifications_is_read_idx] ON [dbo].[notifications]([is_read]);
    ALTER TABLE [dbo].[notifications] ADD CONSTRAINT [notifications_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE CASCADE ON UPDATE NO ACTION;
END;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
