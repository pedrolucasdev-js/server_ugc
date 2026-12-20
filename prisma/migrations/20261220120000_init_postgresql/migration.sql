-- CreateTable
CREATE TABLE "users" (
    "user_id" SERIAL NOT NULL,
    "username" VARCHAR(50) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "avatar_url" TEXT,
    "roblox_user_id" VARCHAR(50),
    "role" VARCHAR(20) NOT NULL DEFAULT 'buyer',
    "masterrole" BOOLEAN NOT NULL DEFAULT false,
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "bio" TEXT,
    "banner_url" TEXT,
    "pix_key" VARCHAR(1000),
    "stripe_account_id" VARCHAR(100),
    "stripe_account_status" VARCHAR(30) DEFAULT 'unconfigured',
    "bank_name" VARCHAR(1000),
    "bank_agency" VARCHAR(1000),
    "bank_account" VARCHAR(1000),
    "bank_account_type" VARCHAR(20) DEFAULT 'corrente',
    "bank_holder_name" VARCHAR(1000),
    "bank_holder_document" VARCHAR(1000),
    "roblox_profile_url" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "asaas_seller_accounts" (
    "user_id" INTEGER NOT NULL,
    "account_id" VARCHAR(100),
    "wallet_id" VARCHAR(100),
    "encrypted_key" TEXT,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "provisioned_at" TIMESTAMP(3),

    CONSTRAINT "asaas_seller_accounts_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "asaas_sandbox_seller_accounts" (
    "user_id" INTEGER NOT NULL,
    "account_id" VARCHAR(100),
    "wallet_id" VARCHAR(100),
    "encrypted_key" TEXT,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "provisioned_at" TIMESTAMP(3),

    CONSTRAINT "asaas_sandbox_seller_accounts_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "seller_withdrawals" (
    "withdrawal_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "environment" VARCHAR(10) NOT NULL,
    "value_cents" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'requested',
    "external_reference" VARCHAR(60) NOT NULL,
    "asaas_transfer_id" VARCHAR(100),
    "pix_key_masked" VARCHAR(100) NOT NULL,
    "destination_hash" VARCHAR(64),
    "failure_reason" VARCHAR(300),
    "requested_ip" VARCHAR(64),
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "seller_withdrawals_pkey" PRIMARY KEY ("withdrawal_id")
);

-- CreateTable
CREATE TABLE "categories" (
    "category_id" SERIAL NOT NULL,
    "parent_id" INTEGER,
    "created_by" INTEGER,
    "name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(150) NOT NULL,
    "asset_type" VARCHAR(20) NOT NULL,
    "description" TEXT,
    "icon_url" TEXT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("category_id")
);

-- CreateTable
CREATE TABLE "products" (
    "item_id" SERIAL NOT NULL,
    "creator_id" INTEGER,
    "category_id" INTEGER,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'BRL',
    "roblox_asset_id" VARCHAR(50),
    "asset_type" VARCHAR(20) NOT NULL,
    "thumbnail_url" TEXT,
    "image_front_url" TEXT,
    "image_back_url" TEXT,
    "image_left_url" TEXT,
    "image_right_url" TEXT,
    "preview_images" TEXT,
    "preview_videos" TEXT,
    "model_3d_url" TEXT,
    "model_3d_filename" VARCHAR(255),
    "model_3d_format" VARCHAR(20),
    "model_3d_filesize" INTEGER,
    "model_3d_files" TEXT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'draft',
    "reserved_order_id" INTEGER,
    "tags" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("item_id")
);

-- CreateTable
CREATE TABLE "orders" (
    "order_id" SERIAL NOT NULL,
    "buyer_id" INTEGER NOT NULL,
    "total_price" DECIMAL(10,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'BRL',
    "total_robux" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'completed',
    "transaction_code" VARCHAR(50) NOT NULL,
    "stripe_session_id" VARCHAR(255),
    "asaas_checkout_id" VARCHAR(100),
    "stripe_payment_intent_id" VARCHAR(255),
    "platform_fee" DECIMAL(10,2) DEFAULT 0,
    "coupon_id" INTEGER,
    "discount_amount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "refund_reason" TEXT,
    "refunded_at" TIMESTAMP(3),
    "downloaded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("order_id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "order_item_id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "product_id" INTEGER NOT NULL,
    "seller_id" INTEGER,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "price_at_purchase" DECIMAL(10,2) NOT NULL,
    "robux_at_purchase" INTEGER NOT NULL DEFAULT 0,
    "platform_fee" DECIMAL(10,2) DEFAULT 0,
    "seller_amount" DECIMAL(10,2) DEFAULT 0,
    "discount_amount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "downloaded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("order_item_id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "notification_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "message" TEXT NOT NULL,
    "type" VARCHAR(30) NOT NULL DEFAULT 'sale',
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "order_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("notification_id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "review_id" SERIAL NOT NULL,
    "seller_id" INTEGER NOT NULL,
    "buyer_id" INTEGER NOT NULL,
    "product_id" INTEGER,
    "rating" INTEGER NOT NULL DEFAULT 5,
    "comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("review_id")
);

-- CreateTable
CREATE TABLE "store_hero" (
    "id" SERIAL NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "subtitle" TEXT,
    "tag" VARCHAR(100),
    "badge" VARCHAR(100),
    "button_text" VARCHAR(100) DEFAULT 'Ver exclusivos',
    "button_link" VARCHAR(255) DEFAULT '/client/produtos_view',
    "secondary_text" VARCHAR(100),
    "secondary_link" VARCHAR(255),
    "layout_mode" VARCHAR(50) NOT NULL DEFAULT 'side_image',
    "banner_url" TEXT,
    "image_url" TEXT,
    "text_align" VARCHAR(20) NOT NULL DEFAULT 'left',
    "overlay_opacity" INTEGER NOT NULL DEFAULT 60,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "slides_json" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_hero_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_orders" (
    "custom_order_id" SERIAL NOT NULL,
    "buyer_id" INTEGER NOT NULL,
    "seller_id" INTEGER NOT NULL,
    "product_id" INTEGER,
    "title" VARCHAR(150) NOT NULL,
    "category" VARCHAR(50) NOT NULL DEFAULT 'model_3d',
    "description" TEXT NOT NULL,
    "budget" DECIMAL(10,2),
    "currency" CHAR(3) NOT NULL DEFAULT 'BRL',
    "deadline_days" INTEGER DEFAULT 7,
    "reference_images" TEXT,
    "contact_method" VARCHAR(50) DEFAULT 'chat',
    "contact_info" VARCHAR(150),
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "seller_notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "payment_enabled" BOOLEAN NOT NULL DEFAULT false,
    "deposit_session_id" VARCHAR(255),
    "balance_session_id" VARCHAR(255),
    "asaas_transfer_reference" VARCHAR(49),
    "platform_fee_cents" INTEGER,

    CONSTRAINT "custom_orders_pkey" PRIMARY KEY ("custom_order_id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "proposal_request_id" VARCHAR(64),
    "message_id" SERIAL NOT NULL,
    "conversation_id" VARCHAR(100) NOT NULL,
    "sender_id" INTEGER NOT NULL,
    "receiver_id" INTEGER NOT NULL,
    "sender_role" VARCHAR(20) NOT NULL,
    "text" TEXT,
    "attachments_json" TEXT,
    "proposal_id" INTEGER,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("message_id")
);

-- CreateTable
CREATE TABLE "platform_settings" (
    "id" SERIAL NOT NULL,
    "setting_key" VARCHAR(50) NOT NULL,
    "fee_percentage" DECIMAL(5,2) NOT NULL DEFAULT 2.5,
    "fee_amount_cents" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "description" VARCHAR(255),
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partnership_requests" (
    "id" SERIAL NOT NULL,
    "submitted_by" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "phone" VARCHAR(120),
    "message" VARCHAR(3000) NOT NULL,
    "partner_type" VARCHAR(20) NOT NULL DEFAULT 'other',
    "link" VARCHAR(300),
    "status" VARCHAR(20) NOT NULL DEFAULT 'new',
    "admin_notes" VARCHAR(2000),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partnership_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_follows" (
    "follow_id" SERIAL NOT NULL,
    "follower_id" INTEGER NOT NULL,
    "seller_id" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "message" VARCHAR(300),
    "responded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seller_follows_pkey" PRIMARY KEY ("follow_id")
);

-- CreateTable
CREATE TABLE "coupons" (
    "coupon_id" SERIAL NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "description" VARCHAR(255),
    "discount_type" VARCHAR(10) NOT NULL,
    "discount_value" DECIMAL(10,2) NOT NULL,
    "max_discount_cents" INTEGER,
    "min_order_cents" INTEGER NOT NULL DEFAULT 0,
    "max_uses" INTEGER,
    "max_uses_per_user" INTEGER NOT NULL DEFAULT 1,
    "starts_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("coupon_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_status_idx" ON "users"("status");

-- CreateIndex
CREATE UNIQUE INDEX "seller_withdrawals_external_reference_key" ON "seller_withdrawals"("external_reference");

-- CreateIndex
CREATE INDEX "seller_withdrawals_user_id_requested_at_idx" ON "seller_withdrawals"("user_id", "requested_at" DESC);

-- CreateIndex
CREATE INDEX "seller_withdrawals_asaas_transfer_id_idx" ON "seller_withdrawals"("asaas_transfer_id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "categories_status_idx" ON "categories"("status");

-- CreateIndex
CREATE INDEX "categories_asset_type_idx" ON "categories"("asset_type");

-- CreateIndex
CREATE INDEX "categories_created_by_idx" ON "categories"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "categories_parent_id_name_key" ON "categories"("parent_id", "name");

-- CreateIndex
CREATE INDEX "products_status_idx" ON "products"("status");

-- CreateIndex
CREATE INDEX "products_asset_type_idx" ON "products"("asset_type");

-- CreateIndex
CREATE INDEX "products_category_id_idx" ON "products"("category_id");

-- CreateIndex
CREATE INDEX "products_creator_id_idx" ON "products"("creator_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_transaction_code_key" ON "orders"("transaction_code");

-- CreateIndex
CREATE INDEX "orders_coupon_id_idx" ON "orders"("coupon_id");

-- CreateIndex
CREATE INDEX "orders_buyer_id_idx" ON "orders"("buyer_id");

-- CreateIndex
CREATE INDEX "orders_status_idx" ON "orders"("status");

-- CreateIndex
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE INDEX "order_items_product_id_idx" ON "order_items"("product_id");

-- CreateIndex
CREATE INDEX "order_items_seller_id_idx" ON "order_items"("seller_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_idx" ON "notifications"("user_id");

-- CreateIndex
CREATE INDEX "notifications_is_read_idx" ON "notifications"("is_read");

-- CreateIndex
CREATE INDEX "reviews_seller_id_idx" ON "reviews"("seller_id");

-- CreateIndex
CREATE INDEX "reviews_buyer_id_idx" ON "reviews"("buyer_id");

-- CreateIndex
CREATE INDEX "custom_orders_buyer_id_idx" ON "custom_orders"("buyer_id");

-- CreateIndex
CREATE INDEX "custom_orders_seller_id_idx" ON "custom_orders"("seller_id");

-- CreateIndex
CREATE INDEX "custom_orders_status_idx" ON "custom_orders"("status");

-- CreateIndex
CREATE INDEX "chat_messages_conversation_id_idx" ON "chat_messages"("conversation_id");

-- CreateIndex
CREATE INDEX "chat_messages_sender_id_idx" ON "chat_messages"("sender_id");

-- CreateIndex
CREATE INDEX "chat_messages_receiver_id_idx" ON "chat_messages"("receiver_id");

-- CreateIndex
CREATE INDEX "chat_messages_created_at_idx" ON "chat_messages"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_settings_setting_key_key" ON "platform_settings"("setting_key");

-- CreateIndex
CREATE INDEX "partnership_requests_status_idx" ON "partnership_requests"("status");

-- CreateIndex
CREATE INDEX "seller_follows_seller_id_status_idx" ON "seller_follows"("seller_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "seller_follows_follower_id_seller_id_key" ON "seller_follows"("follower_id", "seller_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");

-- CreateIndex
CREATE INDEX "coupons_is_active_idx" ON "coupons"("is_active");

-- AddForeignKey
ALTER TABLE "asaas_seller_accounts" ADD CONSTRAINT "asaas_seller_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "asaas_sandbox_seller_accounts" ADD CONSTRAINT "asaas_sandbox_seller_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "seller_withdrawals" ADD CONSTRAINT "seller_withdrawals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("category_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("category_id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("coupon_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("order_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("item_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("item_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "custom_orders" ADD CONSTRAINT "custom_orders_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "custom_orders" ADD CONSTRAINT "custom_orders_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "custom_orders" ADD CONSTRAINT "custom_orders_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("item_id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_receiver_id_fkey" FOREIGN KEY ("receiver_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "custom_orders"("custom_order_id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "seller_follows" ADD CONSTRAINT "seller_follows_follower_id_fkey" FOREIGN KEY ("follower_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "seller_follows" ADD CONSTRAINT "seller_follows_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- ---------------------------------------------------------------------------
-- Regras que o Prisma não representa no schema (vinham das migrations do SQL Server)
-- ---------------------------------------------------------------------------

-- Username único sem diferenciar maiúsculas (o SQL Server já se comportava assim).
CREATE UNIQUE INDEX "users_username_lower_key" ON "users" (LOWER("username"));

-- No SQL Server, NULL contava como valor repetido no UNIQUE (parent_id, name);
-- no PostgreSQL não conta, então categorias principais precisam de um índice próprio.
CREATE UNIQUE INDEX "categories_root_name_key" ON "categories" (LOWER("name")) WHERE "parent_id" IS NULL;

-- Índices únicos parciais (só valem quando a coluna está preenchida).
CREATE UNIQUE INDEX "custom_orders_deposit_session_unique" ON "custom_orders" ("deposit_session_id") WHERE "deposit_session_id" IS NOT NULL;
CREATE UNIQUE INDEX "custom_orders_balance_session_unique" ON "custom_orders" ("balance_session_id") WHERE "balance_session_id" IS NOT NULL;
CREATE UNIQUE INDEX "chat_messages_proposal_request_unique" ON "chat_messages" ("conversation_id", "sender_id", "proposal_request_id") WHERE "proposal_request_id" IS NOT NULL;
CREATE UNIQUE INDEX "orders_asaas_checkout_unique" ON "orders" ("asaas_checkout_id") WHERE "asaas_checkout_id" IS NOT NULL;
-- Impede dois saques simultâneos do mesmo vendedor (clique duplo, duas abas).
CREATE UNIQUE INDEX "seller_withdrawals_one_requested_uq" ON "seller_withdrawals" ("user_id", "environment") WHERE "status" = 'requested';

-- Buscas do webhook do Stripe.
CREATE INDEX "orders_stripe_session_id_idx" ON "orders" ("stripe_session_id");
CREATE INDEX "orders_stripe_payment_intent_id_idx" ON "orders" ("stripe_payment_intent_id");

-- Validações.
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_fee_amount_cents_check" CHECK ("fee_amount_cents" BETWEEN 0 AND 99999999);
ALTER TABLE "seller_withdrawals" ADD CONSTRAINT "seller_withdrawals_value_ck" CHECK ("value_cents" > 0);

-- ---------------------------------------------------------------------------
-- Dados iniciais
-- ---------------------------------------------------------------------------

INSERT INTO "platform_settings" ("setting_key", "fee_percentage", "is_active", "description", "updated_at")
VALUES ('default_fee', 2.50, true, 'Configuracao de taxa padrao da plataforma', CURRENT_TIMESTAMP);

INSERT INTO "categories" ("name", "slug", "asset_type", "status", "updated_at") VALUES
    ('Efeitos visuais — Magia', 'efeitos-visuais-magia', 'other', 'active', CURRENT_TIMESTAMP),
    ('Mapas — Cidades', 'mapas-cidades', 'other', 'active', CURRENT_TIMESTAMP),
    ('Texturas — VFX', 'texturas-vfx', 'other', 'active', CURRENT_TIMESTAMP),
    ('Scripts — Sistemas', 'scripts-sistemas', 'other', 'active', CURRENT_TIMESTAMP),
    ('Pacote de animações personalizável', 'pacote-de-animacoes-personalizavel', 'other', 'active', CURRENT_TIMESTAMP);

INSERT INTO "store_hero" (
    "title", "subtitle", "tag", "badge", "button_text", "button_link", "secondary_text", "secondary_link",
    "layout_mode", "banner_url", "image_url", "text_align", "overlay_opacity", "is_active", "slides_json", "updated_at"
) VALUES (
    'Compre itens únicos para publicar no seu projeto.',
    'Escolha produtos com estoque exclusivo e licença única para evitar cópias.',
    'PRODUTOS EXCLUSIVOS',
    'Apenas 1 licença',
    'Ver exclusivos',
    '/client/produtos_view',
    'Explorar Mercado UGC',
    '/client/produtos_view',
    'side_image',
    '',
    '/images/hero-wings.jpg',
    'left',
    60,
    true,
    '[{"tag":"PRODUTOS EXCLUSIVOS","title":"Compre itens únicos para publicar no seu projeto.","subtitle":"Escolha produtos com estoque exclusivo e licença única para evitar cópias.","buttonText":"Ver exclusivos","buttonLink":"/client/produtos_view","image":"/images/hero-wings.jpg","badge":"Apenas 1 licença","layoutMode":"side_image"},{"tag":"ESPECIAL HALLOWEEN","title":"Assets 3D Assustadores & Capuzes Místicos.","subtitle":"Abóboras, fantasias e itens temáticos desenvolvidos por criadores UGC verificados.","buttonText":"Explorar Halloween","buttonLink":"/client/produtos_view","image":"/images/pumpkin-warrior.jpg","badge":"Edição Limitada","layoutMode":"side_image"},{"tag":"DESTAQUES DA SEMANA","title":"Veículos, Roupas e Colecionáveis Únicos.","subtitle":"Modelos 3D com malha otimizada e arquivos prontos para download imediato.","buttonText":"Ver Colecionáveis","buttonLink":"/client/produtos_view","image":"/images/burger-car.jpg","badge":"Script & 3D Pronto","layoutMode":"side_image"}]',
    CURRENT_TIMESTAMP
);
