-- 1) Seguidores: o cliente segue o vendedor e o vendedor aprova antes de qualquer mensagem.
IF OBJECT_ID(N'dbo.seller_follows', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[seller_follows] (
        [follow_id] INT NOT NULL IDENTITY(1,1),
        [follower_id] INT NOT NULL,
        [seller_id] INT NOT NULL,
        [status] NVARCHAR(20) NOT NULL CONSTRAINT [seller_follows_status_df] DEFAULT 'pending',
        [message] NVARCHAR(300) NULL,
        [responded_at] DATETIME2 NULL,
        [created_at] DATETIME2 NOT NULL CONSTRAINT [seller_follows_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        [updated_at] DATETIME2 NOT NULL,
        CONSTRAINT [seller_follows_pkey] PRIMARY KEY CLUSTERED ([follow_id]),
        CONSTRAINT [seller_follows_follower_id_seller_id_key] UNIQUE NONCLUSTERED ([follower_id], [seller_id]),
        CONSTRAINT [seller_follows_follower_id_fkey] FOREIGN KEY ([follower_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [seller_follows_seller_id_fkey] FOREIGN KEY ([seller_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [seller_follows_seller_id_status_idx] ON [dbo].[seller_follows]([seller_id], [status]);

    -- Quem já conversa ou já tem pedido personalizado com o vendedor vira seguidor aprovado,
    -- para não interromper negociações em andamento.
    EXEC(N'
    INSERT INTO [dbo].[seller_follows] ([follower_id], [seller_id], [status], [responded_at], [created_at], [updated_at])
    SELECT pairs.[follower_id], pairs.[seller_id], N''accepted'', SYSUTCDATETIME(), SYSUTCDATETIME(), SYSUTCDATETIME()
    FROM (
        SELECT CASE WHEN m.[sender_role] = N''buyer'' THEN m.[sender_id] ELSE m.[receiver_id] END AS [follower_id],
               CASE WHEN m.[sender_role] = N''buyer'' THEN m.[receiver_id] ELSE m.[sender_id] END AS [seller_id]
        FROM [dbo].[chat_messages] m
        UNION
        SELECT co.[buyer_id], co.[seller_id] FROM [dbo].[custom_orders] co
    ) AS pairs
    WHERE pairs.[follower_id] IS NOT NULL AND pairs.[seller_id] IS NOT NULL
      AND pairs.[follower_id] <> pairs.[seller_id]
      AND EXISTS (SELECT 1 FROM [dbo].[users] u WHERE u.[user_id] = pairs.[follower_id])
      AND EXISTS (SELECT 1 FROM [dbo].[users] u WHERE u.[user_id] = pairs.[seller_id]);
    ');
END;

-- 2) Cupons de desconto criados pelo master.
IF OBJECT_ID(N'dbo.coupons', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[coupons] (
        [coupon_id] INT NOT NULL IDENTITY(1,1),
        [code] NVARCHAR(40) NOT NULL,
        [description] NVARCHAR(255) NULL,
        [discount_type] NVARCHAR(10) NOT NULL,
        [discount_value] DECIMAL(10,2) NOT NULL,
        [max_discount_cents] INT NULL,
        [min_order_cents] INT NOT NULL CONSTRAINT [coupons_min_order_cents_df] DEFAULT 0,
        [max_uses] INT NULL,
        [max_uses_per_user] INT NOT NULL CONSTRAINT [coupons_max_uses_per_user_df] DEFAULT 1,
        [starts_at] DATETIME2 NULL,
        [expires_at] DATETIME2 NULL,
        [is_active] BIT NOT NULL CONSTRAINT [coupons_is_active_df] DEFAULT 1,
        [created_by] INT NULL,
        [created_at] DATETIME2 NOT NULL CONSTRAINT [coupons_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        [updated_at] DATETIME2 NOT NULL,
        CONSTRAINT [coupons_pkey] PRIMARY KEY CLUSTERED ([coupon_id]),
        CONSTRAINT [coupons_code_key] UNIQUE NONCLUSTERED ([code]),
        CONSTRAINT [coupons_created_by_fkey] FOREIGN KEY ([created_by]) REFERENCES [dbo].[users]([user_id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [coupons_is_active_idx] ON [dbo].[coupons]([is_active]);
END;

IF COL_LENGTH(N'dbo.orders', N'coupon_id') IS NULL
BEGIN
    ALTER TABLE [dbo].[orders] ADD [coupon_id] INT NULL;
END;

IF COL_LENGTH(N'dbo.orders', N'discount_amount') IS NULL
BEGIN
    ALTER TABLE [dbo].[orders] ADD [discount_amount] DECIMAL(10,2) NOT NULL CONSTRAINT [orders_discount_amount_df] DEFAULT 0;
END;

IF COL_LENGTH(N'dbo.order_items', N'discount_amount') IS NULL
BEGIN
    ALTER TABLE [dbo].[order_items] ADD [discount_amount] DECIMAL(10,2) NOT NULL CONSTRAINT [order_items_discount_amount_df] DEFAULT 0;
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'orders_coupon_id_idx' AND object_id = OBJECT_ID(N'dbo.orders'))
BEGIN
    EXEC(N'CREATE NONCLUSTERED INDEX [orders_coupon_id_idx] ON [dbo].[orders]([coupon_id]);');
END;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'orders_coupon_id_fkey')
BEGIN
    EXEC(N'ALTER TABLE [dbo].[orders] ADD CONSTRAINT [orders_coupon_id_fkey] FOREIGN KEY ([coupon_id]) REFERENCES [dbo].[coupons]([coupon_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;');
END;
