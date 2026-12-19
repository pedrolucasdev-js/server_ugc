-- Subcategorias: categorias principais (parent_id nulo) são do usuário master;
-- subcategorias (parent_id preenchido) são cadastradas pelos vendedores.
IF COL_LENGTH(N'dbo.categories', N'parent_id') IS NULL
BEGIN
    ALTER TABLE [dbo].[categories] ADD [parent_id] INT NULL;
END;

IF COL_LENGTH(N'dbo.categories', N'created_by') IS NULL
BEGIN
    ALTER TABLE [dbo].[categories] ADD [created_by] INT NULL;
END;

-- O slug da subcategoria leva o slug da categoria principal como prefixo.
IF EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID(N'dbo.categories') AND name = N'slug' AND max_length < 300
)
BEGIN
    ALTER TABLE [dbo].[categories] DROP CONSTRAINT [categories_slug_key];
    ALTER TABLE [dbo].[categories] ALTER COLUMN [slug] NVARCHAR(150) NOT NULL;
    ALTER TABLE [dbo].[categories] ADD CONSTRAINT [categories_slug_key] UNIQUE NONCLUSTERED ([slug]);
END;

-- O nome passa a ser único dentro da mesma categoria principal
-- (ex.: "Acessórios" pode existir em "Cabeça" e em "Tronco").
IF EXISTS (SELECT 1 FROM sys.objects WHERE name = N'categories_name_key' AND parent_object_id = OBJECT_ID(N'dbo.categories'))
BEGIN
    ALTER TABLE [dbo].[categories] DROP CONSTRAINT [categories_name_key];
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'categories_parent_id_name_key' AND object_id = OBJECT_ID(N'dbo.categories'))
BEGIN
    EXEC(N'ALTER TABLE [dbo].[categories] ADD CONSTRAINT [categories_parent_id_name_key] UNIQUE NONCLUSTERED ([parent_id], [name]);');
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'categories_created_by_idx' AND object_id = OBJECT_ID(N'dbo.categories'))
BEGIN
    EXEC(N'CREATE NONCLUSTERED INDEX [categories_created_by_idx] ON [dbo].[categories]([created_by]);');
END;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'categories_parent_id_fkey')
BEGIN
    EXEC(N'ALTER TABLE [dbo].[categories] ADD CONSTRAINT [categories_parent_id_fkey] FOREIGN KEY ([parent_id]) REFERENCES [dbo].[categories]([category_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;');
END;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'categories_created_by_fkey')
BEGIN
    EXEC(N'ALTER TABLE [dbo].[categories] ADD CONSTRAINT [categories_created_by_fkey] FOREIGN KEY ([created_by]) REFERENCES [dbo].[users]([user_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;');
END;
