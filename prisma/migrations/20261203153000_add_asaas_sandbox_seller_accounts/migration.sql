BEGIN TRY
    BEGIN TRANSACTION;

    CREATE TABLE [dbo].[asaas_sandbox_seller_accounts] (
        [user_id] INT NOT NULL,
        [account_id] NVARCHAR(100),
        [wallet_id] NVARCHAR(100),
        [encrypted_key] NVARCHAR(MAX),
        [requested_at] DATETIME2 NOT NULL CONSTRAINT [asaas_sandbox_seller_accounts_requested_at_df] DEFAULT CURRENT_TIMESTAMP,
        [provisioned_at] DATETIME2,
        CONSTRAINT [asaas_sandbox_seller_accounts_pkey] PRIMARY KEY CLUSTERED ([user_id]),
        CONSTRAINT [asaas_sandbox_seller_accounts_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
