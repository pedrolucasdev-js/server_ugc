BEGIN TRY
BEGIN TRAN;

ALTER TABLE [dbo].[custom_orders] ADD
    [payment_enabled] BIT NOT NULL CONSTRAINT [custom_orders_payment_enabled_df] DEFAULT 0,
    [deposit_session_id] NVARCHAR(255) NULL,
    [balance_session_id] NVARCHAR(255) NULL;

EXEC(N'CREATE UNIQUE INDEX [custom_orders_deposit_session_unique]
    ON [dbo].[custom_orders] ([deposit_session_id]) WHERE [deposit_session_id] IS NOT NULL');
EXEC(N'CREATE UNIQUE INDEX [custom_orders_balance_session_unique]
    ON [dbo].[custom_orders] ([balance_session_id]) WHERE [balance_session_id] IS NOT NULL');

-- Instalações novas precisam da tabela. Bancos com chat ativo preservam as mensagens existentes.
IF OBJECT_ID(N'[dbo].[chat_messages]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[chat_messages] (
        [message_id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [chat_messages_pkey] PRIMARY KEY,
        [conversation_id] NVARCHAR(100) NOT NULL,
        [sender_id] INT NOT NULL,
        [receiver_id] INT NOT NULL,
        [sender_role] NVARCHAR(20) NOT NULL,
        [text] NVARCHAR(MAX) NULL,
        [attachments_json] NVARCHAR(MAX) NULL,
        [proposal_id] INT NULL,
        [is_read] BIT NOT NULL CONSTRAINT [chat_messages_is_read_df] DEFAULT 0,
        [created_at] DATETIME2 NOT NULL CONSTRAINT [chat_messages_created_at_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [chat_messages_sender_id_fkey] FOREIGN KEY ([sender_id]) REFERENCES [dbo].[users] ([user_id]),
        CONSTRAINT [chat_messages_receiver_id_fkey] FOREIGN KEY ([receiver_id]) REFERENCES [dbo].[users] ([user_id]),
        CONSTRAINT [chat_messages_proposal_id_fkey] FOREIGN KEY ([proposal_id]) REFERENCES [dbo].[custom_orders] ([custom_order_id]) ON DELETE SET NULL
    );

    CREATE INDEX [chat_messages_conversation_id_idx] ON [dbo].[chat_messages] ([conversation_id]);
    CREATE INDEX [chat_messages_sender_id_idx] ON [dbo].[chat_messages] ([sender_id]);
    CREATE INDEX [chat_messages_receiver_id_idx] ON [dbo].[chat_messages] ([receiver_id]);
    CREATE INDEX [chat_messages_created_at_idx] ON [dbo].[chat_messages] ([created_at]);
END;

ALTER TABLE [dbo].[chat_messages] ADD [proposal_request_id] NVARCHAR(64) NULL;
EXEC(N'CREATE UNIQUE INDEX [chat_messages_proposal_request_unique]
    ON [dbo].[chat_messages] ([conversation_id], [sender_id], [proposal_request_id])
    WHERE [proposal_request_id] IS NOT NULL');

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
