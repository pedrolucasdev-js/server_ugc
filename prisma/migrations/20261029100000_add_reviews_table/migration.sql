BEGIN TRY

BEGIN TRAN;

IF OBJECT_ID(N'[dbo].[reviews]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[reviews] (
        [review_id] INT NOT NULL IDENTITY(1,1),
        [seller_id] INT NOT NULL,
        [buyer_id] INT NOT NULL,
        [product_id] INT,
        [rating] INT NOT NULL CONSTRAINT [reviews_rating_df] DEFAULT 5,
        [comment] NVARCHAR(max),
        [created_at] DATETIME2 NOT NULL CONSTRAINT [reviews_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        [updated_at] DATETIME2 NOT NULL,
        CONSTRAINT [reviews_pkey] PRIMARY KEY CLUSTERED ([review_id])
    );
    CREATE NONCLUSTERED INDEX [reviews_seller_id_idx] ON [dbo].[reviews]([seller_id]);
    CREATE NONCLUSTERED INDEX [reviews_buyer_id_idx] ON [dbo].[reviews]([buyer_id]);
    ALTER TABLE [dbo].[reviews] ADD CONSTRAINT [reviews_seller_id_fkey] FOREIGN KEY ([seller_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE CASCADE ON UPDATE NO ACTION;
    ALTER TABLE [dbo].[reviews] ADD CONSTRAINT [reviews_buyer_id_fkey] FOREIGN KEY ([buyer_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
    ALTER TABLE [dbo].[reviews] ADD CONSTRAINT [reviews_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([item_id]) ON DELETE SET NULL ON UPDATE NO ACTION;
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
