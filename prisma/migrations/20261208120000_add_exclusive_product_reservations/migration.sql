IF COL_LENGTH(N'dbo.products', N'reserved_order_id') IS NULL
BEGIN
    ALTER TABLE [dbo].[products] ADD [reserved_order_id] INT NULL;

    UPDATE product
    SET [status] = N'sold'
    FROM [dbo].[products] product
    WHERE product.[status] = N'published'
      AND EXISTS (
        SELECT 1
        FROM [dbo].[order_items] item
        JOIN [dbo].[orders] sale ON sale.[order_id] = item.[order_id]
        WHERE item.[product_id] = product.[item_id] AND sale.[status] = N'completed'
      );
END;
