BEGIN TRY

BEGIN TRAN;

-- 1. Adicionar coluna masterrole na tabela users
IF NOT EXISTS (
    SELECT * FROM sys.columns 
    WHERE object_id = OBJECT_ID(N'[dbo].[users]') 
    AND name = 'masterrole'
)
BEGIN
    ALTER TABLE [dbo].[users] ADD [masterrole] BIT NOT NULL CONSTRAINT [users_masterrole_df] DEFAULT 0;
END;

-- Atribui masterrole = 1 para administradores existentes usando dynamic SQL para evitar erro de compilação em lote
EXEC sp_executesql N'UPDATE [dbo].[users] SET [masterrole] = 1 WHERE [role] = ''admin''';

-- 2. Criar tabela store_hero se não existir
IF OBJECT_ID(N'[dbo].[store_hero]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[store_hero] (
        [id] INT NOT NULL IDENTITY(1,1),
        [title] NVARCHAR(255) NOT NULL,
        [subtitle] NVARCHAR(MAX),
        [tag] NVARCHAR(100),
        [badge] NVARCHAR(100),
        [button_text] NVARCHAR(100) CONSTRAINT [store_hero_button_text_df] DEFAULT 'Ver exclusivos',
        [button_link] NVARCHAR(255) CONSTRAINT [store_hero_button_link_df] DEFAULT '/client/produtos_view',
        [secondary_text] NVARCHAR(100),
        [secondary_link] NVARCHAR(255),
        [layout_mode] NVARCHAR(50) NOT NULL CONSTRAINT [store_hero_layout_mode_df] DEFAULT 'side_image',
        [banner_url] NVARCHAR(MAX),
        [image_url] NVARCHAR(MAX),
        [text_align] NVARCHAR(20) NOT NULL CONSTRAINT [store_hero_text_align_df] DEFAULT 'left',
        [overlay_opacity] INT NOT NULL CONSTRAINT [store_hero_overlay_opacity_df] DEFAULT 60,
        [is_active] BIT NOT NULL CONSTRAINT [store_hero_is_active_df] DEFAULT 1,
        [slides_json] NVARCHAR(MAX),
        [created_at] DATETIME2 NOT NULL CONSTRAINT [store_hero_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        [updated_at] DATETIME2 NOT NULL CONSTRAINT [store_hero_updated_at_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [store_hero_pkey] PRIMARY KEY CLUSTERED ([id])
    );

    INSERT INTO [dbo].[store_hero] (
        [title],
        [subtitle],
        [tag],
        [badge],
        [button_text],
        [button_link],
        [secondary_text],
        [secondary_link],
        [layout_mode],
        [banner_url],
        [image_url],
        [text_align],
        [overlay_opacity],
        [is_active],
        [slides_json]
    ) VALUES (
        N'Compre itens únicos para publicar no seu projeto.',
        N'Escolha produtos com estoque exclusivo e licença única para evitar cópias.',
        N'PRODUTOS EXCLUSIVOS',
        N'Apenas 1 licença',
        N'Ver exclusivos',
        N'/client/produtos_view',
        N'Explorar Mercado UGC',
        N'/client/produtos_view',
        N'side_image',
        N'',
        N'/images/hero-wings.jpg',
        N'left',
        60,
        1,
        N'[{"tag":"PRODUTOS EXCLUSIVOS","title":"Compre itens únicos para publicar no seu projeto.","subtitle":"Escolha produtos com estoque exclusivo e licença única para evitar cópias.","buttonText":"Ver exclusivos","buttonLink":"/client/produtos_view","image":"/images/hero-wings.jpg","badge":"Apenas 1 licença","layoutMode":"side_image"},{"tag":"ESPECIAL HALLOWEEN","title":"Assets 3D Assustadores & Capuzes Místicos.","subtitle":"Abóboras, fantasias e itens temáticos desenvolvidos por criadores UGC verificados.","buttonText":"Explorar Halloween","buttonLink":"/client/produtos_view","image":"/images/pumpkin-warrior.jpg","badge":"Edição Limitada","layoutMode":"side_image"},{"tag":"DESTAQUES DA SEMANA","title":"Veículos, Roupas e Colecionáveis Únicos.","subtitle":"Modelos 3D com malha otimizada e arquivos prontos para download imediato.","buttonText":"Ver Colecionáveis","buttonLink":"/client/produtos_view","image":"/images/burger-car.jpg","badge":"Script & 3D Pronto","layoutMode":"side_image"}]'
    );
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
