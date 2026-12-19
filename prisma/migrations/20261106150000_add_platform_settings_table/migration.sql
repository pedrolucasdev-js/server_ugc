-- Criar tabela platform_settings para gerenciamento exclusivo pelo Master
IF OBJECT_ID(N'[dbo].[platform_settings]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[platform_settings] (
        [id] INT NOT NULL IDENTITY(1,1),
        [setting_key] NVARCHAR(50) NOT NULL,
        [fee_percentage] DECIMAL(5, 2) NOT NULL CONSTRAINT [platform_settings_fee_df] DEFAULT 2.50,
        [is_active] BIT NOT NULL CONSTRAINT [platform_settings_is_active_df] DEFAULT 1,
        [description] NVARCHAR(255),
        [updated_by_user_id] INT,
        [created_at] DATETIME2 NOT NULL CONSTRAINT [platform_settings_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        [updated_at] DATETIME2 NOT NULL CONSTRAINT [platform_settings_updated_at_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [platform_settings_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [platform_settings_setting_key_unique] UNIQUE NONCLUSTERED ([setting_key])
    );

    -- Insere configuração padrão
    INSERT INTO [dbo].[platform_settings] (
        [setting_key],
        [fee_percentage],
        [is_active],
        [description]
    )
    VALUES (
        'default_fee',
        2.50,
        1,
        'Configuracao de taxa padrao da plataforma'
    );
END

