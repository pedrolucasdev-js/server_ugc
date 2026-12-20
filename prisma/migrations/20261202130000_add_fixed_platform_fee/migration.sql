SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH(N'[dbo].[platform_settings]', N'fee_amount_cents') IS NULL
    ALTER TABLE [dbo].[platform_settings] ADD
        [fee_amount_cents] INT NOT NULL CONSTRAINT [platform_settings_fee_amount_cents_df] DEFAULT 0
        CONSTRAINT [platform_settings_fee_amount_cents_check] CHECK ([fee_amount_cents] BETWEEN 0 AND 99999999);

COMMIT TRANSACTION;
