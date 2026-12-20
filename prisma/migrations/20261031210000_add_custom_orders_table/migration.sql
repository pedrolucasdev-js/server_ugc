BEGIN TRY

BEGIN TRAN;

-- 1. Criar tabela custom_orders se não existir
IF OBJECT_ID(N'[dbo].[custom_orders]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[custom_orders] (
        [custom_order_id] INT NOT NULL IDENTITY(1,1),
        [buyer_id] INT NOT NULL,
        [seller_id] INT NOT NULL,
        [product_id] INT NULL,
        [title] NVARCHAR(150) NOT NULL,
        [category] NVARCHAR(50) NOT NULL CONSTRAINT [custom_orders_category_df] DEFAULT 'model_3d',
        [description] NVARCHAR(MAX) NOT NULL,
        [budget] DECIMAL(10,2) NULL,
        [currency] CHAR(3) NOT NULL CONSTRAINT [custom_orders_currency_df] DEFAULT 'BRL',
        [deadline_days] INT NULL CONSTRAINT [custom_orders_deadline_days_df] DEFAULT 7,
        [reference_images] NVARCHAR(MAX) NULL,
        [contact_method] NVARCHAR(50) NULL CONSTRAINT [custom_orders_contact_method_df] DEFAULT 'chat',
        [contact_info] NVARCHAR(150) NULL,
        [status] NVARCHAR(30) NOT NULL CONSTRAINT [custom_orders_status_df] DEFAULT 'pending',
        [seller_notes] NVARCHAR(MAX) NULL,
        [created_at] DATETIME2 NOT NULL CONSTRAINT [custom_orders_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        [updated_at] DATETIME2 NOT NULL CONSTRAINT [custom_orders_updated_at_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [custom_orders_pkey] PRIMARY KEY CLUSTERED ([custom_order_id]),
        CONSTRAINT [custom_orders_buyer_id_fkey] FOREIGN KEY ([buyer_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [custom_orders_seller_id_fkey] FOREIGN KEY ([seller_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [custom_orders_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([item_id]) ON DELETE SET NULL ON UPDATE NO ACTION
    );

    CREATE NONCLUSTERED INDEX [custom_orders_buyer_id_idx] ON [dbo].[custom_orders]([buyer_id]);
    CREATE NONCLUSTERED INDEX [custom_orders_seller_id_idx] ON [dbo].[custom_orders]([seller_id]);
    CREATE NONCLUSTERED INDEX [custom_orders_status_idx] ON [dbo].[custom_orders]([status]);
END;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRAN;
    THROW;
END CATCH;
