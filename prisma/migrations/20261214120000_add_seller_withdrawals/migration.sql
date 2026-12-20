-- Saques do vendedor: transferência Pix da subconta Asaas para a chave Pix do perfil.
-- O registro é gravado ANTES da chamada ao Asaas, para que nenhum saque fique sem rastro.
IF OBJECT_ID(N'dbo.seller_withdrawals', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[seller_withdrawals] (
        [withdrawal_id] INT NOT NULL IDENTITY(1,1),
        [user_id] INT NOT NULL,
        [environment] NVARCHAR(10) NOT NULL,
        [value_cents] INT NOT NULL,
        [status] NVARCHAR(20) NOT NULL CONSTRAINT [seller_withdrawals_status_df] DEFAULT N'requested',
        [external_reference] NVARCHAR(60) NOT NULL,
        [asaas_transfer_id] NVARCHAR(100),
        [pix_key_masked] NVARCHAR(100) NOT NULL,
        [failure_reason] NVARCHAR(300),
        [requested_ip] NVARCHAR(64),
        [requested_at] DATETIME2 NOT NULL CONSTRAINT [seller_withdrawals_requested_at_df] DEFAULT CURRENT_TIMESTAMP,
        [updated_at] DATETIME2 NOT NULL CONSTRAINT [seller_withdrawals_updated_at_df] DEFAULT CURRENT_TIMESTAMP,
        [completed_at] DATETIME2,
        CONSTRAINT [seller_withdrawals_pkey] PRIMARY KEY CLUSTERED ([withdrawal_id]),
        CONSTRAINT [seller_withdrawals_external_reference_key] UNIQUE NONCLUSTERED ([external_reference]),
        CONSTRAINT [seller_withdrawals_value_ck] CHECK ([value_cents] > 0),
        CONSTRAINT [seller_withdrawals_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [seller_withdrawals_user_id_requested_at_idx]
        ON [dbo].[seller_withdrawals]([user_id], [requested_at] DESC);
    -- Impede dois saques simultâneos do mesmo vendedor (clique duplo, duas abas).
    CREATE UNIQUE NONCLUSTERED INDEX [seller_withdrawals_one_requested_uq]
        ON [dbo].[seller_withdrawals]([user_id], [environment])
        WHERE [status] = N'requested';
END;
